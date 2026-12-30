import type { DatabaseAdapter, Payload, PayloadRequest } from "payload";

import { AsyncLocalStorage } from "node:async_hooks";

import type { Logger } from "@nexload-sdk/logger";

export type AfterCommitCallback = () => void | Promise<void>;
/**
 * Names a callback or value inside one transaction. A string is the same key wherever it is used. A symbol belongs to
 * the code that created it, so two copies of a package never replace each other's callback.
 */
export type AfterCommitKey = string | symbol;
export type RunAfterCommitOptions = {
  /**
   * Starts the callback after the commit and does not hold up the save. At most 100 run in the background for one
   * Payload instance; above that the commit waits for the callback. Default: `false`.
   */
  background?: boolean;
};
export type AfterCommitLogger = Pick<Logger, "error" | "warn">;

/** What one Payload instance offers after installation. Copies of this package call each other through it. */
export interface AfterCommitInstance {
  /** The adapter whose commits run the callbacks. */
  readonly db: DatabaseAdapter;
  register(
    req: PayloadRequest,
    key: AfterCommitKey,
    fn: AfterCommitCallback,
    options?: RunAfterCommitOptions,
  ): void;
  /** True when all started callbacks have settled, false when some still run after `timeoutMs`. */
  flush(timeoutMs: number): Promise<boolean>;
  /** The value of `key` in the open transaction of the request. Undefined without one. */
  value<T extends object>(
    req: PayloadRequest,
    key: AfterCommitKey,
    create: () => T,
  ): T | undefined;
}

// The number changes with the shape of the instance, so a copy with another shape finds no installation.
const REGISTRY_SYMBOL = Symbol.for("@nexload-sdk/payload-hooks/after-commit/4");

/** The property that marks a request. Copies share it, because they share what a flow wrote with that request. */
export const REQUEST_TOKEN = Symbol.for(
  "@nexload-sdk/payload-hooks/request/4",
);

type Registry = {
  instances: WeakMap<Payload, AfterCommitInstance>;
  /** What the current flow last wrote. One for the process, because Node.js 22 never releases one that is in use. */
  writeContext: AsyncLocalStorage<unknown>;
};

type GlobalWithRegistry = typeof globalThis & { [REGISTRY_SYMBOL]?: Registry };

function getRegistry(): Registry {
  const g = globalThis as GlobalWithRegistry;
  g[REGISTRY_SYMBOL] ??= {
    instances: new WeakMap(),
    writeContext: new AsyncLocalStorage(),
  };

  return g[REGISTRY_SYMBOL];
}

const { instances, writeContext } = getRegistry();

export { writeContext };

export function getInstance(payload: Payload): AfterCommitInstance | undefined {
  return instances.get(payload);
}

export function setInstance(
  payload: Payload,
  instance: AfterCommitInstance,
): void {
  instances.set(payload, instance);
}
