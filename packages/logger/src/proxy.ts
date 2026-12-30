import type { LogBindings, Logger, LogLevel } from "./types.js";

import { getActiveLogger } from "./config.js";
import { copyReadable } from "./copy.js";
import { writeFailure } from "./log-method.js";

type ActiveLogger = ReturnType<typeof getActiveLogger>;

function mergeBindings(bindings: LogBindings | undefined, additional: LogBindings): LogBindings {
  try {
    return { ...bindings, ...additional };
  } catch {
    // A getter throws. The child must still exist, with the other bindings.
    return { ...bindings, ...copyReadable(additional) };
  }
}

export function createProxy(bindings?: LogBindings): Logger {
  let root: ActiveLogger | undefined;
  let child: ActiveLogger | undefined;

  function resolve(active: ActiveLogger): ActiveLogger {
    if (!bindings) {
      return active;
    }

    if (!child || root !== active) {
      child = active.child(bindings);
      root = active;
    }

    return child;
  }

  function forward(level: LogLevel): Logger[LogLevel] {
    return (objOrMsg, msg) => {
      const active = getActiveLogger();

      // A child of this API never has its own level, so a disabled call does not need the child.
      if (!active.isLevelEnabled(level)) return;

      try {
        resolve(active)[level](objOrMsg instanceof Error ? { err: objOrMsg } : objOrMsg, msg);
      } catch (error) {
        // The hook in the pino options catches a failed line. What is left is a failed child, and the browser.
        // If the bindings of the child are the reason, the root can still write the line.
        writeFailure(
          (fields, text) => { resolve(active)[level](fields, text); },
          (fields, text) => { active[level](fields, text); },
          error,
          typeof objOrMsg === "string" ? objOrMsg : msg,
        );
      }
    };
  }

  return {
    trace: forward("trace"),
    debug: forward("debug"),
    info: forward("info"),
    success: forward("success"),
    warn: forward("warn"),
    error: forward("error"),
    fatal: forward("fatal"),
    child: (additionalBindings) => createProxy(mergeBindings(bindings, additionalBindings)),
    isLevelEnabled: (level) => getActiveLogger().isLevelEnabled(level),
  };
}
