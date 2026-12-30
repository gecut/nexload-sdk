import { createHealthManager, defineHealthCheck } from "../../dist/index.js";

/** Never settles and ignores every signal. */
export const hang = () => new Promise(() => {});

export const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
}

/** Waits for a condition, not for a fixed time. */
export async function until(condition, message = "condition") {
  const end = Date.now() + 1_500;

  while (!condition()) {
    if (Date.now() > end) throw new Error(`Not reached: ${message}`);
    await delay(1);
  }
}

/** A controller whose signal reports how many abort listeners it still holds. */
export function countedController() {
  const controller = new AbortController();
  const { signal } = controller;
  const listeners = new Set();
  const add = signal.addEventListener.bind(signal);
  const remove = signal.removeEventListener.bind(signal);
  let added = 0;

  signal.addEventListener = (type, listener, options) => {
    added += 1;
    listeners.add(listener);
    add(type, listener, options);
  };
  signal.removeEventListener = (type, listener, options) => {
    listeners.delete(listener);
    remove(type, listener, options);
  };

  return { controller, signal, added: () => added, left: () => listeners.size };
}

/** A runtime whose clock moves only when the test moves it. */
export function fakeRuntime() {
  const clock = { now: 1_000 };

  return {
    clock,
    runtime: {
      name: "unknown",
      now: () => clock.now,
      uptimeSeconds: () => null,
      getRuntimeInfo: () => ({ name: "unknown" }),
    },
  };
}

export const check = (run, options = {}) => defineHealthCheck({
  name: "check",
  scopes: ["readiness"],
  run,
  ...options,
});

export const manager = (checks, options = {}) => createHealthManager({
  service: { name: "test" },
  checks: [checks].flat(),
  ...options,
});
