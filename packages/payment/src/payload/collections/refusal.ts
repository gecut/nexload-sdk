import { APIError } from "payload";

import type { PaymentError } from "../../core/errors.js";

/**
 * What a collection hook throws to refuse a write. Payload answers 500 "Something went wrong." to a `PaymentError`, so
 * the admin would not see the reason. A Local API caller finds the `PaymentError` in `cause`.
 */
export function refusal(error: PaymentError, status: number, message: string): APIError {
  const refused = new APIError(message, status, { code: error.code, ...error.details }, true);

  // The constructor of APIError puts `data` there.
  refused.cause = error;

  return refused;
}
