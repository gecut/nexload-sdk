import os from "node:os";
import process from "node:process";

import { HEALTH_ERROR_CODES } from "@nexload-sdk/healthcheck";

type Listener = (signal: string) => void;

interface SignalEntry {
  handler: () => void
  /**
   * Weak, because the process lives longer than a manager: a manager that a hot reload has replaced
   * is never disposed. The function that `onSignals` returns keeps the listener alive instead.
   */
  listeners: Set<WeakRef<Listener>>
}

const REGISTRY_KEY = Symbol.for("@nexload-sdk/healthcheck-node/signals");

/** On `globalThis`, so every loaded copy of this package shares one handler per signal. */
function registry (): Map<string, SignalEntry> {
  const holder = globalThis as typeof globalThis & { [REGISTRY_KEY]?: Map<string, SignalEntry> };

  return holder[REGISTRY_KEY] ??= new Map();
}

function assertSignal (name: string): asserts name is NodeJS.Signals {
  if (!Object.hasOwn(
    os.constants.signals, name
  )) {
    // Node.js accepts any event name, so tracking would be off without a word.
    const error = new Error(`shutdownSignals: "${name}" is not a signal of this platform.`);
    error.name = HEALTH_ERROR_CODES.HEALTHCHECK_INVALID_CONFIG;

    throw error;
  }
}

/** Removes the listener and all that were collected. The handler goes with the last one. */
function drop (
  signal: NodeJS.Signals, listener?: Listener
): void {
  const entry = registry().get(signal);

  if (!entry) return;

  for (const reference of entry.listeners) {
    const current = reference.deref();

    if (!current || current === listener) entry.listeners.delete(reference);
  }

  if (entry.listeners.size === 0) uninstall(signal);
}

function uninstall (signal: NodeJS.Signals): void {
  const entry = registry().get(signal);

  if (!entry) return;

  registry().delete(signal);
  process.off(
    signal, entry.handler
  );
}

function install (signal: NodeJS.Signals): SignalEntry {
  const entry: SignalEntry = {
    listeners: new Set(),
    handler () {
      // A listener may dispose its manager and remove this handler, so only the others count.
      const isAlone = process.listeners(signal).every((other) => other === entry.handler);

      try {
        for (const reference of entry.listeners) reference.deref()?.(signal);
      } finally {
        // A signal listener turns off the default action of the signal. Without another listener nobody
        // would end the process, so give the signal back. In `finally`, because a listener may throw.
        if (isAlone) {
          uninstall(signal);
          process.kill(
            process.pid, signal
          );
        }
      }
    },
  };

  registry().set(
    signal, entry
  );
  // First in line: Node.js removes a `once` listener before it calls it. Behind the `once` listener of an
  // app this handler would find itself alone and end the process in the middle of the drain.
  process.prependListener(
    signal, entry.handler
  );

  return entry;
}

/**
 * Calls back on each signal, with one handler per signal for the whole process.
 * Keep the returned function: it ends the tracking, and the callback is dropped when nothing holds it.
 */
export function onSignals (
  signals: readonly string[], callback: Listener
): () => void {
  const names = signals.map((name) => {
    assertSignal(name);

    return name;
  });
  // Its own function per call, so two calls with the same callback do not end each other.
  const listener: Listener = (signal) => callback(signal);
  const reference = new WeakRef(listener);

  for (const name of names) {
    drop(name);
    (registry().get(name) ?? install(name)).listeners.add(reference);
  }

  return () => {
    for (const name of names) {
      drop(
        name, listener
      );
    }
  };
}
