import type { LogBindings } from "./types.js";

export const isBrowser = true;

const runtime: { process?: Partial<typeof globalThis.process> } = globalThis;

// esbuild injects this for shared code that reads the runtime environment. Some pages have a `process` without `env`.
export const browserProcess = runtime.process?.env ? runtime.process : { env: {} };

export type Outside = <T>(read: () => T) => T;

/** There is no async context to leave here. */
export function captureOutside(): Outside {
  return (read) => read();
}

export function withLogContext<T>(_bindings: LogBindings, fn: () => T): T {
  return fn();
}

export function getLogContext(): LogBindings {
  return {};
}

export function newTraceId(): string {
  return globalThis.crypto.randomUUID();
}
