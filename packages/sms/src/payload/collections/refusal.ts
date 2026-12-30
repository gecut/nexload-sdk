import { APIError } from "payload";

import type { SmsError } from "../../core/errors.js";

/**
 * What a collection hook throws to refuse a write. Payload answers 500 "Something went wrong." to an `SmsError`, so the
 * admin would not see the reason. A Local API caller finds the `SmsError` in `cause`.
 */
export function refusal(error: SmsError, status: number, message: string): APIError {
  const refused = new APIError(message, status, { code: error.code, ...error.details }, true);

  // The constructor of APIError puts `data` there.
  refused.cause = error;

  return refused;
}
