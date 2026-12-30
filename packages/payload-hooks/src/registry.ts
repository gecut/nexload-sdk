import type { DatabaseAdapter, Payload, PayloadRequest } from "payload";

import { AsyncLocalStorage } from "node:async_hooks";

import type { Logger } from "@nexload-sdk/logger";

export type AfterCommitCallback = () => void | Promise<void>;
export type AfterCommitLogger = Pick<Logger, "error" | "warn">;

/** What one Payload instance offers after installation. Copies of this package call each other through it. */
export interface AfterCommitInstance {
  /** The adapter whose commits run the callbacks. */
  readonly db: DatabaseAdapter;
  register(req: PayloadRequest, key: string, fn: AfterCommitCallback): void;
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
