import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import type { AnySmsTemplates } from "../../core/templates.js";

/** Key under `config.custom` where the plugin leaves what `enqueueSms` and `purgeSmsMessages` need. */
export const SMS_RUNTIME_KEY = "nexloadSms";

/** How long finished messages stay, in milliseconds. A status without a time is kept. */
export type SmsRetention = { sentMs?: number; failedMs?: number };

export type SmsRuntime = { templates: AnySmsTemplates; retention?: SmsRetention; logger: Logger };

/** What the plugin left in the config. `caller` names the public function in the error. */
export function smsRuntime(req: PayloadRequest, caller: string): SmsRuntime {
  const runtime = (req.payload.config.custom as Record<string, unknown> | undefined)?.[SMS_RUNTIME_KEY] as SmsRuntime | undefined;

  if (!runtime) throw new TypeError(`${caller}: smsPlugin is not installed in this Payload config.`);

  return runtime;
}
