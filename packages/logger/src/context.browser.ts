import type { LogBindings } from "./types.js";

export const isBrowser = true;

// esbuild injects this for shared code that reads the runtime environment.
const runtime: { process?: typeof globalThis.process } = globalThis;
export const browserProcess = runtime.process ?? { env: {} };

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
