import type { AsyncLocalStorage } from "node:async_hooks";
import type { PayloadRequest } from "payload";

/** A transaction that `withTransaction` opened. */
export type Owned = {
  /** Set as soon as the transaction is open. */
  id?: string | number;
  /** The joined calls that are still running. */
  joined: Set<Promise<unknown>>;
  /** The COMMIT or ROLLBACK, from the moment that it starts. After a COMMIT it also waits for the after-commit callbacks. */
  ending?: Promise<void>;
  /** True when `ending` has settled. */
  isOver: boolean;
};

type Registry = {
  /** The last transaction that `withTransaction` opened on each request. */
  owned: WeakMap<PayloadRequest, Owned>;
  /** The endings that the current flow runs in, such as the one that waits for this after-commit callback. */
  endings: AsyncLocalStorage<readonly Owned[]>;
};

// Each package that uses this one has its own bundled copy, and the calls of all copies share the transaction of a
// request. The number changes with the shape of the registry, so a copy with another shape does not read this one.
const REGISTRY_SYMBOL = Symbol.for("@nexload-sdk/payload-db/transactions/1");

type GlobalWithRegistry = typeof globalThis & { [REGISTRY_SYMBOL]?: Registry };

const globals = globalThis as GlobalWithRegistry;

function createRegistry(): Registry {
  // Not an import: the packages that bundle this code are built for every platform and refuse one of a Node.js module.
  const { AsyncLocalStorage: Storage } = process.getBuiltinModule("node:async_hooks");

  return { owned: new WeakMap(), endings: new Storage() };
}

export const registry = (globals[REGISTRY_SYMBOL] ??= createRegistry());
