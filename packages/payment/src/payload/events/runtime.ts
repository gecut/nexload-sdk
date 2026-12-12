import type { Payload } from "payload";

import { type Logger, logger as rootLogger } from "@nexload-sdk/logger";

import type { PaymentEvent, PaymentEventHandlers } from "../options.js";

/** What event dispatch needs at run time. The plugin stores it on `config.custom` so every `writeEvent` call site can reach it. */
export type EventRuntime = {
  handlers: Partial<PaymentEventHandlers>;
  logger: Logger;
};

export type { PaymentEvent };

export const EVENT_RUNTIME_KEY = "nexloadPaymentEvents";

/** The runtime the plugin installed, or an empty one (events are stored but nothing is delivered). */
export function getEventRuntime(payload: Payload): EventRuntime {
  const custom = payload.config.custom as Record<string, unknown> | undefined;
  const runtime = custom?.[EVENT_RUNTIME_KEY] as EventRuntime | undefined;

  return runtime ?? { handlers: {}, logger: rootLogger.child({ module: "payment.payload" }) };
}
