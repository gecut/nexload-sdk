import type { Logger } from "@nexload-sdk/logger";
import type { InferOperationsClient } from "@nexload-sdk/payload-operations/client";
import type { Money } from "@nexload-sdk/persian";
import type { Opener } from "@nexload-sdk/seal/open";

import { createCmsCaller, isAbortLike, openCredentials, translateDefinedError, withDeadline as withKitDeadline } from "@nexload-sdk/plugin-kit/api";

import type { AdapterContext, InvoiceItem, ParsedCallback, PaymentAdapter } from "../adapter/types.js";
import type { paymentContract } from "../contract/index.js";

import { isPaymentError, PaymentError, type PaymentErrorCode, paymentErrorMessagesFa } from "../core/errors.js";

/** The operations client API uses to reach CMS, authenticated with the service token (for example through `baseInit`). */
export type PaymentCmsClient = InferOperationsClient<typeof paymentContract>;

/** What the server's operations share, resolved once by `createPaymentServer`. */
export type ServerRuntime = {
  cms: PaymentCmsClient["payment"];
  /**
   * Awaits a CMS operation, translates its defined errors to `PaymentError`, and gives up with `CMS_TIMEOUT` after
   * `cmsTimeoutMs`. CMS may still finish the operation then, so the caller treats the outcome as unknown.
   */
  callCms: <T>(operation: (signal: AbortSignal) => Promise<T>) => Promise<T>;
  adapters: ReadonlyMap<string, PaymentAdapter>;
  credentials: Pick<Opener, "open">;
  callbackUrl: string;
  resultUrl: string;
  log: Logger;
  fetch: typeof fetch;
  adapterTimeoutMs: number;
  eligibilityTimeoutMs: number;
  cmsTimeoutMs: number;
};

/**
 * A defined CMS operation error carries a payment error code; it becomes a `PaymentError` so hosts
 * handle one error type. Anything else (network, undefined server errors) is returned unchanged.
 */
export function toPaymentError(error: unknown): unknown {
  return translateDefinedError(error, paymentErrorMessagesFa, (code: PaymentErrorCode, cause) => new PaymentError(code, undefined, { cause }), isPaymentError);
}

/** Makes `ServerRuntime.callCms`. */
export function cmsCaller(timeoutMs: number): ServerRuntime["callCms"] {
  return createCmsCaller(toPaymentError, { timeoutMs, onTimeout: (ms) => new PaymentError("CMS_TIMEOUT", { timeoutMs: ms }) });
}

/**
 * Runs `run` with an `AbortSignal` that fires after `ms` and rejects with `GATEWAY_TIMEOUT` at that
 * moment, even if the adapter ignores the signal. When `cutOff` aborts first, it rejects with the reason of `cutOff`;
 * give it only to a call that is safe to cut off.
 */
export function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>, cutOff?: AbortSignal): Promise<T> {
  return withKitDeadline(ms, run, (timeoutMs) => new PaymentError("GATEWAY_TIMEOUT", { timeoutMs }), cutOff ? { signal: cutOff } : {});
}

/** Whether a provider call ran out of time. A silent CMS (`CMS_TIMEOUT`) is not one. */
export function isTimeout(error: unknown): boolean {
  if (isPaymentError(error)) return error.code === "GATEWAY_TIMEOUT";

  return isAbortLike(error);
}

/**
 * Opens and validates a method's credentials. The schema error is dropped on purpose: its issues
 * can quote the plaintext values.
 */
export function credentialsFor(runtime: ServerRuntime, adapter: PaymentAdapter, sealed: string | null): Promise<Record<string, unknown>> {
  return openCredentials({
    opener: runtime.credentials,
    schema: adapter.descriptor.credentials,
    sealed,
    fail: (code) => {
      if (code === "INVALID_CREDENTIALS_MISSING") return new PaymentError("INVALID_CREDENTIALS", { reason: "missing" });
      if (code === "INVALID_CREDENTIALS_SCHEMA") return new PaymentError("INVALID_CREDENTIALS", { reason: "schema" });

      return new PaymentError(code);
    },
  });
}

export function callbackUrlFor(runtime: ServerRuntime, attemptId: string): string {
  return `${runtime.callbackUrl.replace(/\/+$/, "")}/${encodeURIComponent(attemptId)}`;
}

export type ContextInput = {
  credentials: Record<string, unknown>;
  mode: "sandbox" | "live";
  attempt: AdapterContext["attempt"];
  amount: Money;
  /** Set only for `request`. */
  invoice?: AdapterContext["invoice"];
  items?: InvoiceItem[] | undefined;
  customer?: { mobile: string; nationalCode?: string | undefined } | undefined;
  callback?: ParsedCallback | undefined;
  /** Set only for a task that the provider has accepted before. */
  previous?: AdapterContext["previous"];
};

export function contextFor(runtime: ServerRuntime, adapter: PaymentAdapter, input: ContextInput, signal: AbortSignal): AdapterContext {
  return {
    credentials: input.credentials,
    mode: input.mode,
    attempt: input.attempt,
    amount: input.amount,
    ...(input.invoice ? { invoice: input.invoice } : {}),
    ...(input.items ? { items: input.items } : {}),
    ...(input.customer
      ? { customer: { mobile: input.customer.mobile, ...(input.customer.nationalCode === undefined ? {} : { nationalCode: input.customer.nationalCode }) } }
      : {}),
    ...(input.callback ? { callback: input.callback } : {}),
    ...(input.previous ? { previous: input.previous } : {}),
    callbackUrl: callbackUrlFor(runtime, input.attempt.id),
    fetch: runtime.fetch,
    signal,
    logger: runtime.log.child({ provider: adapter.descriptor.type }),
  };
}

/** What one worker pass over attempts or tasks did. */
export type PassSummary = {
  /** For the log line of the pass. */
  counts: Record<string, number>;
  /** CMS gave out as many rows as were asked for, so more may be waiting. */
  full: boolean;
  /** Rows that reached a stored final result. Without one, a pass that follows at once would only repeat this one. */
  stored: number;
};

export function bump(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}
