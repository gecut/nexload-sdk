import type { PayloadRequest } from "payload";

import { SmsError } from "../../core/errors.js";
import { type ActiveProvider, readActiveProvider } from "../messages/rows.js";

/** `sms.getActiveProvider`: for immediate sends. */
export async function getActiveProvider(req: PayloadRequest): Promise<ActiveProvider> {
  const provider = await readActiveProvider(req);

  if (!provider) throw new SmsError("NO_ACTIVE_PROVIDER");

  return provider;
}
