import { AsyncLocalStorage } from "node:async_hooks";

import type { LogBindings } from "./types.js";

export { randomUUID as newTraceId } from "node:crypto";
export const isBrowser: boolean = false;

// Share context across every copy of this module in the process, like the state in config.ts.
const contextKey = Symbol.for("@nexload-sdk/logger/context");
const runtime = globalThis as typeof globalThis & {
  [contextKey]?: AsyncLocalStorage<LogBindings>;
};
const context = (runtime[contextKey] ??= new AsyncLocalStorage<LogBindings>());

/** Runs a function in the async context in which this runner was made. */
export type Outside = <T>(read: () => T) => T;

export function captureOutside(): Outside {
  return AsyncLocalStorage.snapshot();
}

export function withLogContext<T>(bindings: LogBindings, fn: () => T): T {
  return context.run({ ...context.getStore(), ...bindings }, fn);
}

export function getLogContext(): LogBindings {
  // Pino mutates the mixin result when merging per-call fields.
  return { ...context.getStore() };
}
