import type { DatabaseAdapter, Payload, PayloadRequest } from "payload";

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

type GlobalWithRegistry = typeof globalThis & {
  [REGISTRY_SYMBOL]?: WeakMap<Payload, AfterCommitInstance>;
};

function getRegistry(): WeakMap<Payload, AfterCommitInstance> {
  const g = globalThis as GlobalWithRegistry;
  g[REGISTRY_SYMBOL] ??= new WeakMap<Payload, AfterCommitInstance>();

  return g[REGISTRY_SYMBOL];
}

const registry = getRegistry();

export function getInstance(payload: Payload): AfterCommitInstance | undefined {
  return registry.get(payload);
}

export function setInstance(
  payload: Payload,
  instance: AfterCommitInstance,
): void {
  registry.set(payload, instance);
}
