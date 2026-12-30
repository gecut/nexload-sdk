import type { LogEntry, Logger, LoggerOptions } from "./types.js";

import { createPinoLogger, replaceConfiguration } from "./config.js";

export type LogCapture = {
  /** The parsed lines, always the same array. */
  entries: LogEntry[];
  /** Empties `entries`. */
  clear(): void;
  /** Puts back the configuration from before the capture. A second call changes nothing. */
  restore(): void;
  /** The same as `restore`. */
  [Symbol.dispose](): void;
};

function collectEntries() {
  const entries: LogEntry[] = [];

  return {
    entries,
    destination: {
      write(line: string) {
        entries.push(JSON.parse(line) as LogEntry);
      },
    },
    clear() {
      entries.length = 0;
    },
  };
}

/** Creates a logger of its own. It does not see the lines of the shared `logger`. */
export function createTestLogger(options: Partial<LoggerOptions> = {}): {
  logger: Logger;
  entries: LogEntry[];
  clear(): void;
} {
  const { entries, destination, clear } = collectEntries();

  return { logger: createPinoLogger({ ...options, destination }), entries, clear };
}

/** Captures the lines of the shared `logger` and its children, in every copy of this package, until `restore`. */
export function captureLogs(
  options: Partial<Omit<LoggerOptions, "destination" | "force" | "pretty">> = {},
): LogCapture {
  const { entries, destination, clear } = collectEntries();
  const restore = replaceConfiguration({ ...options, destination });

  return { entries, clear, restore, [Symbol.dispose]: restore };
}
