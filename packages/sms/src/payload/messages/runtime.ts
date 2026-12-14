import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import type { AnySmsTemplates } from "../../core/templates.js";

/** Key under `config.custom` where the plugin leaves what `enqueueSms` needs. */
export const SMS_RUNTIME_KEY = "nexloadSms";

export type SmsRuntime = { templates: AnySmsTemplates; logger: Logger };

export function smsRuntime(req: PayloadRequest): SmsRuntime {
  const runtime = (req.payload.config.custom as Record<string, unknown> | undefined)?.[SMS_RUNTIME_KEY] as SmsRuntime | undefined;

  if (!runtime) throw new TypeError("enqueueSms: smsPlugin is not installed in this Payload config.");

  return runtime;
}
