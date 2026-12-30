import type { HealthRunOptions, RetryPolicy } from "./types.js";

import { HEALTH_ERROR_CODES } from "./errors.js";

/** The longest delay a timer can hold. A longer one fires at once. */
export const MAX_TIMER_MS = 2_147_483_647;

export function invalidConfig (message: string): Error {
  const error = new Error(message);
  error.name = HEALTH_ERROR_CODES.HEALTHCHECK_INVALID_CONFIG;

  return error;
}

export function assertDuration (
  name: string, value: number | undefined
): void {
  if (value === undefined) return;

  if (typeof value !== "number" || !(value > 0 && value <= MAX_TIMER_MS)) {
    throw invalidConfig(`${name} must be more than 0 and at most ${MAX_TIMER_MS} milliseconds, got ${String(value)}.`);
  }
}

export function assertConcurrency (
  name: string, value: number
): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw invalidConfig(`${name} must be a whole number of 1 or more, got ${String(value)}.`);
  }
}

export function assertRetries (
  name: string, retries: RetryPolicy | undefined
): void {
  const { attempts = 0, delayMs = 0, } = retries ?? {};

  if (!Number.isSafeInteger(attempts) || attempts < 0) {
    throw invalidConfig(`${name}.attempts must be a whole number of 0 or more, got ${String(attempts)}.`);
  }

  if (!Number.isFinite(delayMs) || delayMs < 0) {
    throw invalidConfig(`${name}.delayMs must be 0 or more milliseconds, got ${String(delayMs)}.`);
  }
}

export function assertRunOptions (options: HealthRunOptions): void {
  assertDuration(
    "run() timeoutMs", options.timeoutMs
  );
  assertDuration(
    "run() budgetMs", options.budgetMs
  );
}
