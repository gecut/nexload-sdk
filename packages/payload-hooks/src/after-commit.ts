import type { Payload, PayloadRequest, Plugin } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import logger from "@nexload-sdk/logger";

export type AfterCommitCallback = () => void | Promise<void>;
export type AfterCommitPluginOptions = { logger?: Pick<Logger, "error"> };

type AfterCommitLogger = Pick<Logger, "error">;
type TransactionId = string | number;

type FlushingState = {
  callbacks: Map<string, AfterCommitCallback>;
  started: Set<string>;
};

type RegistryEntry = {
  pending: Map<TransactionId, Map<string, AfterCommitCallback>>;
  flushing: Map<TransactionId, FlushingState>;
  logger: AfterCommitLogger;
};

const MISSING_PLUGIN_ERROR =
  "[payload-hooks] runAfterCommit requires afterCommitPlugin()";

const REGISTRY_SYMBOL = Symbol.for("@nexload-sdk/payload-hooks/after-commit");

type GlobalWithRegistries = typeof globalThis & {
  [REGISTRY_SYMBOL]?: WeakMap<Payload, RegistryEntry>;
};

function getRegistries(): WeakMap<Payload, RegistryEntry> {
  const g = globalThis as GlobalWithRegistries;
  g[REGISTRY_SYMBOL] ??= new WeakMap<Payload, RegistryEntry>();

  return g[REGISTRY_SYMBOL];
}

const registries = getRegistries();

let defaultLogger: AfterCommitLogger | undefined;

function getDefaultLogger(): AfterCommitLogger {
  defaultLogger ??= logger.child({ module: "payload-hooks" });

  return defaultLogger;
}

async function runSafe(
  log: AfterCommitLogger,
  key: string,
  fn: AfterCommitCallback,
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    try {
      log.error(
        { event: "payload-hooks.after_commit.callback_failed", key, err },
        "After-commit callback failed",
      );
    } catch {
      // Never let a failing logger reject the commit.
    }
  }
}

function scheduleImmediate(
  log: AfterCommitLogger,
  key: string,
  fn: AfterCommitCallback,
): void {
  queueMicrotask(() => {
    void runSafe(log, key, fn);
  });
}

function isThenable(
  value: unknown,
): value is PromiseLike<TransactionId | null | undefined> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as PromiseLike<unknown>).then === "function"
  );
}

function install(payload: Payload, log: AfterCommitLogger): void {
  if (registries.has(payload)) {
    return;
  }

  const entry: RegistryEntry = {
    pending: new Map(),
    flushing: new Map(),
    logger: log,
  };
  registries.set(payload, entry);

  const db = payload.db;
  const originalCommit = db.commitTransaction.bind(db);
  const originalRollback = db.rollbackTransaction.bind(db);

  db.commitTransaction = async (id) => {
    const txId = await id;

    // Keep the pending queue reachable while the adapter commits, so
    // registrations made during an in-flight COMMIT join it.
    try {
      await originalCommit(txId);
    } catch (error) {
      entry.pending.delete(txId);
      throw error;
    }

    const callbacks = entry.pending.get(txId);
    entry.pending.delete(txId);

    if (callbacks) {
      const flushState: FlushingState = {
        callbacks,
        started: new Set(),
      };
      entry.flushing.set(txId, flushState);
      try {
        for (const [key, fn] of callbacks) {
          flushState.started.add(key);
          await runSafe(entry.logger, key, fn);
        }
      } finally {
        entry.flushing.delete(txId);
      }
    }
  };

  db.rollbackTransaction = async (id) => {
    const txId = await id;
    entry.pending.delete(txId);

    return originalRollback(txId);
  };

  if (typeof db.destroy === "function") {
    const originalDestroy = db.destroy.bind(db);
    db.destroy = async () => {
      entry.pending.clear();
      for (const flushState of entry.flushing.values()) {
        flushState.callbacks.clear();
      }
      entry.flushing.clear();

      return originalDestroy();
    };
  }
}

export function afterCommitPlugin(options?: AfterCommitPluginOptions): Plugin {
  return (config) => ({
    ...config,
    onInit: async (payload) => {
      install(payload, options?.logger ?? getDefaultLogger());
      await config.onInit?.(payload);
    },
  });
}

/**
 * Returns true once `afterCommitPlugin()` has run `onInit` for this Payload instance.
 */
export function isAfterCommitInstalled(payload: Payload): boolean {
  return registries.has(payload);
}

export function runAfterCommit(
  req: PayloadRequest,
  key: string,
  fn: AfterCommitCallback,
): void {
  const entry = registries.get(req.payload);

  if (!entry) {
    throw new Error(MISSING_PLUGIN_ERROR);
  }

  const store = (resolvedId: TransactionId | null | undefined): void => {
    if (!resolvedId) {
      scheduleImmediate(entry.logger, key, fn);

      return;
    }

    const activeFlush = entry.flushing.get(resolvedId);

    if (activeFlush) {
      if (!activeFlush.started.has(key)) {
        activeFlush.callbacks.set(key, fn);
      }

      return;
    }

    let txCallbacks = entry.pending.get(resolvedId);

    if (!txCallbacks) {
      txCallbacks = new Map();
      entry.pending.set(resolvedId, txCallbacks);
    }
    txCallbacks.set(key, fn);
  };

  const txId = req.transactionID;

  if (!txId) {
    scheduleImmediate(entry.logger, key, fn);

    return;
  }

  if (isThenable(txId)) {
    txId.then(store, () => {});

    return;
  }

  store(txId);
}
