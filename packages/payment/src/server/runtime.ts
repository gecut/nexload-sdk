import type { Logger } from "@nexload-sdk/logger";
import type { InferOperationsClient } from "@nexload-sdk/payload-operations/client";
import type { Money } from "@nexload-sdk/persian";
import type { Opener } from "@nexload-sdk/seal/open";

import { createCmsCaller, isAbortLike, openCredentials, translateDefinedError, withDeadline as withKitDeadline } from "@nexload-sdk/plugin-kit/api";

import type { AdapterContext, InvoiceItem, ParsedCallback, PaymentAdapter, VerifyResult } from "../adapter/types.js";
import type { paymentContract } from "../contract/index.js";

import { isPaymentError, PaymentError, type PaymentErrorCode, paymentErrorMessagesFa } from "../core/errors.js";

/** The operations client API uses to reach CMS, authenticated with the service token (for example through `baseInit`). */
export type PaymentCmsClient = InferOperationsClient<typeof paymentContract>;

/** What the server's operations share, resolved once by `createPaymentServer`. */
export type ServerRuntime = {
  cms: PaymentCmsClient["payment"];
  adapters: ReadonlyMap<string, PaymentAdapter>;
  credentials: Pick<Opener, "open">;
  callbackUrl: string;
  resultUrl: string;
  log: Logger;
  fetch: typeof fetch;
  adapterTimeoutMs: number;
  eligibilityTimeoutMs: number;
};

/**
 * A defined CMS operation error carries a payment error code; it becomes a `PaymentError` so hosts
 * handle one error type. Anything else (network, undefined server errors) is returned unchanged.
 */
export function toPaymentError(error: unknown): unknown {
  return translateDefinedError(error, paymentErrorMessagesFa, (code: PaymentErrorCode, cause) => new PaymentError(code, undefined, { cause }), isPaymentError);
}

/** Awaits a CMS operation, translating its defined errors to `PaymentError`. */
export const callCms = createCmsCaller(toPaymentError);

/**
 * Runs `run` with an `AbortSignal` that fires after `ms` and rejects with `GATEWAY_TIMEOUT` at that
 * moment, even if the adapter ignores the signal.
 */
export function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  return withKitDeadline(ms, run, (timeoutMs) => new PaymentError("GATEWAY_TIMEOUT", { timeoutMs }));
}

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
    callbackUrl: callbackUrlFor(runtime, input.attempt.id),
    fetch: runtime.fetch,
    signal,
    logger: runtime.log.child({ provider: adapter.descriptor.type }),
  };
}

/**
 * Whether a success answer lacks the verified amount. Such an answer cannot be checked against the
 * attempt, so API records it `retryable` (never as a mismatch) and logs it as an error.
 */
export function lacksVerifiedAmount(result: VerifyResult): boolean {
  return (result.status === "paid" || result.status === "already-verified") && (result.verifiedAmount as unknown) === undefined;
}

/** A provider verify or inquiry result as `recordVerification` takes it, with `providerData` redacted by the adapter. */
export function toReport(adapter: PaymentAdapter, result: VerifyResult) {
  return {
    status: result.status,
    ...(result.verifiedAmount === undefined ? {} : { verifiedAmount: result.verifiedAmount }),
    ...(result.refNumber === undefined ? {} : { refNumber: result.refNumber }),
    ...(result.cardMasked === undefined ? {} : { cardMasked: result.cardMasked }),
    ...(result.failureCode === undefined ? {} : { failureCode: result.failureCode }),
    ...(result.providerData === undefined ? {} : { providerData: adapter.redact(result.providerData) }),
    ...(result.providerRef === undefined ? {} : { providerRef: result.providerRef }),
  };
}
