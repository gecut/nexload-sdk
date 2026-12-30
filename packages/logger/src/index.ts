import type { Logger } from "./types.js";

import { createProxy } from "./proxy.js";

export { configureLogger, getLoggerService, getPayloadLoggerConfig } from "./config.js";
export type { PayloadLoggerConfig } from "./config.js";
export { getLogContext, withLogContext } from "./context.node.js";
export { DEFAULT_REDACT_PATHS } from "./redact.js";
export { resolveTraceId, TRACE_HEADER, traceHeaders } from "./trace.js";
export type {
  LogBindings,
  LogEntry,
  Logger,
  LoggerOptions,
  LogLevel,
} from "./types.js";

export const logger: Logger = createProxy();
export default logger;
