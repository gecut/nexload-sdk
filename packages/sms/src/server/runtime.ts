import type { Logger } from "@nexload-sdk/logger";
import type { InferOperationsClient } from "@nexload-sdk/payload-operations/client";
import type { Opener } from "@nexload-sdk/seal/open";

import { adapterErrorFields, createCmsCaller, isAbortLike, openCredentials, translateDefinedError, withDeadline as withKitDeadline } from "@nexload-sdk/plugin-kit/api";

import type { SmsAdapter } from "../adapter/types.js";
import type { smsContract } from "../contract/index.js";
import type { AnySmsTemplates } from "../core/templates.js";

import { isSmsError, SmsError, type SmsErrorCode, smsErrorMessagesFa } from "../core/errors.js";
import { maskReceptor } from "../core/receptor.js";
import { checkTokens } from "../core/templates.js";

/** The operations client API uses to reach CMS, authenticated with the service token (for example through `baseInit`). */
export type SmsCmsClient = InferOperationsClient<typeof smsContract>;

/** What the server's operations share, resolved once by `createSmsServer`. */
export type SmsRuntime = {
  cms: SmsCmsClient["sms"];
  adapters: ReadonlyMap<string, SmsAdapter>;
  templates: AnySmsTemplates;
  credentials: Pick<Opener, "open">;
  log: Logger;
  fetch: typeof fetch;
  adapterTimeoutMs: number;
  /**
   * Runs one CMS operation with a deadline; pass `signal` on, it ends the request. A defined error becomes an `SmsError`. A call
   * past the deadline rejects with a `TimeoutError` (`isAbortLike`), and CMS may still have finished it.
   */
  callCms: <T>(operation: (signal: AbortSignal) => Promise<T>) => Promise<T>;
};

export type DeliveryProvider = { providerId: string; providerType: string; sender?: string | undefined; sealedCredentials: string | null };

export type SendOutcome = { kind: "sent"; messageId?: string; providerData?: unknown } | { kind: "failed"; code: string } | { kind: "retry"; code: string };

/**
 * A defined CMS operation error carries an SMS error code; it becomes an `SmsError` so hosts
 * handle one error type. Anything else (network, undefined server errors) is returned unchanged.
 */
export function toSmsError(error: unknown): unknown {
  return translateDefinedError(error, smsErrorMessagesFa, (code: SmsErrorCode, cause) => new SmsError(code, undefined, { cause }), isSmsError);
}

/** Longest failure code and provider message id the contract accepts (`ReportResultSchema`). */
const MAX_CODE_LENGTH = 100;
const MAX_MESSAGE_ID_LENGTH = 200;

/** A provider's failure code or retry code cut to what the contract accepts, so one odd answer cannot make its own report fail. */
export function clipCode(code: string): string {
  return code.slice(0, MAX_CODE_LENGTH);
}

/** The result of `deliver` as a `sent` or `failed` contract result, with the provider's strings cut to the contract's limits. */
export function immediateResult(outcome: SendOutcome): { outcome: "sent"; providerMessageId?: string; providerData?: unknown } | { outcome: "failed"; code: string } {
  if (outcome.kind !== "sent") return { outcome: "failed", code: clipCode(outcome.code) };

  return {
    outcome: "sent",
    ...(outcome.messageId === undefined ? {} : { providerMessageId: outcome.messageId.slice(0, MAX_MESSAGE_ID_LENGTH) }),
    ...(outcome.providerData === undefined ? {} : { providerData: outcome.providerData }),
  };
}

/** The longest delay a timer can hold. A longer one would fire at once. */
export const MAX_TIMER_MS = 2 ** 31 - 1;

/** `SmsRuntime.callCms` with a deadline of `timeoutMs` for each call. */
export function createCallCms(timeoutMs: number): SmsRuntime["callCms"] {
  return createCmsCaller(toSmsError, { timeoutMs, onTimeout: (ms) => new DOMException(`CMS did not answer within ${ms} ms.`, "TimeoutError") });
}

/**
 * Runs `run` with an `AbortSignal` that fires after `ms` and rejects with `PROVIDER_TIMEOUT` at that
 * moment, even if the adapter ignores the signal.
 */
export function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  return withKitDeadline(ms, run, (timeoutMs) => new SmsError("PROVIDER_TIMEOUT", { timeoutMs }));
}

export function isTimeout(error: unknown): boolean {
  if (isSmsError(error)) return error.code === "PROVIDER_TIMEOUT";

  return isAbortLike(error);
}

/** The retry code for an adapter throw: an account problem is held (see `isHeldRetryCode`), a timeout and anything else is not. */
function retryCode(error: unknown): "PROVIDER_ACCOUNT" | "PROVIDER_TIMEOUT" | "PROVIDER_ERROR" {
  if (isSmsError(error) && error.code === "PROVIDER_ACCOUNT") return "PROVIDER_ACCOUNT";

  return isTimeout(error) ? "PROVIDER_TIMEOUT" : "PROVIDER_ERROR";
}

/**
 * Opens and validates a provider's credentials. The schema error is dropped on purpose: its issues
 * can quote the plaintext values.
 */
export function credentialsFor(runtime: SmsRuntime, adapter: SmsAdapter, sealed: string | null): Promise<Record<string, unknown>> {
  return openCredentials({
    opener: runtime.credentials,
    schema: adapter.descriptor.credentials,
    sealed,
    fail: (code) => {
      if (code === "INVALID_CREDENTIALS_MISSING") return new SmsError("INVALID_CREDENTIALS", { reason: "missing" });
      if (code === "INVALID_CREDENTIALS_SCHEMA") return new SmsError("INVALID_CREDENTIALS", { reason: "schema" });

      return new SmsError(code);
    },
  });
}

/**
 * The provider's answer without secrets, ready to store. The provider has accepted the message by now, so a throwing
 * `redact` must not turn into a retry (a second SMS): the answer is dropped and the failure logged.
 */
function redacted(runtime: SmsRuntime, adapter: SmsAdapter, raw: unknown, fields: Record<string, unknown>): { providerData?: unknown } {
  if (raw === undefined) return {};

  try {
    return { providerData: adapter.redact(raw) };
  } catch (error) {
    runtime.log.warn({ event: "sms.provider.redact_failed", ...fields, error: adapterErrorFields(error), outcome: "failure" }, "Adapter redact failed; the provider answer is not stored");

    return {};
  }
}

/**
 * Sends one message through the provider and classifies the result (decision D10). Never throws.
 * Logs carry the template, provider and masked receptor only: never tokens or credentials.
 */
export async function deliver(runtime: SmsRuntime, provider: DeliveryProvider, message: { template: string; receptor: string; tokens: Record<string, string> }): Promise<SendOutcome> {
  try {
    const template = runtime.templates.get(message.template);

    // CMS accepted this template but this API does not know it: a deploy-order gap, so the message waits (held) instead of failing.
    if (!template) return { kind: "retry", code: "TEMPLATE_NOT_DEPLOYED" };

    let tokens: Record<string, string>;

    try {
      tokens = checkTokens(template, message.tokens);
    } catch (error) {
      if (isSmsError(error)) return { kind: "failed", code: "INVALID_TOKENS" };

      throw error;
    }

    const adapter = runtime.adapters.get(provider.providerType);
    const mapping = template.providers[provider.providerType];

    if (!adapter || mapping === undefined) return { kind: "retry", code: "PROVIDER_UNMAPPED" };

    let credentials: Record<string, unknown>;

    try {
      credentials = await credentialsFor(runtime, adapter, provider.sealedCredentials);
    } catch (error) {
      if (isSmsError(error)) return { kind: "retry", code: error.code };

      throw error;
    }

    const startedAt = Date.now();
    const fields = { template: template.name, provider: provider.providerType, receptor: maskReceptor(message.receptor) };

    try {
      const result = await withDeadline(runtime.adapterTimeoutMs, (signal) =>
        adapter.send({
          credentials,
          mapping,
          template,
          receptor: message.receptor,
          tokens,
          ...(provider.sender ? { sender: provider.sender } : {}),
          fetch: runtime.fetch,
          signal,
          logger: runtime.log.child({ provider: provider.providerType }),
        }),
      );

      if (result.status === "sent") {
        runtime.log.debug({ event: "sms.provider.sent", ...fields, durationMs: Date.now() - startedAt, outcome: "success" }, "Provider accepted the SMS");

        return {
          kind: "sent",
          ...(result.messageId === undefined ? {} : { messageId: result.messageId }),
          ...redacted(runtime, adapter, result.providerData, fields),
        };
      }

      runtime.log.warn({ event: "sms.provider.refused", ...fields, code: result.failureCode, durationMs: Date.now() - startedAt, outcome: "failure" }, "Provider refused the SMS for good");

      return { kind: "failed", code: result.failureCode };
    } catch (error) {
      // The adapter refused the tokens before any call (for example a value the provider would cut): the same tokens fail every time.
      if (isSmsError(error) && error.code === "INVALID_TOKENS") {
        runtime.log.warn({ event: "sms.provider.refused", ...fields, code: "INVALID_TOKENS", durationMs: Date.now() - startedAt, outcome: "failure" }, "Adapter refused the tokens; the SMS fails for good");

        return { kind: "failed", code: "INVALID_TOKENS" };
      }

      runtime.log.warn(
        { event: "sms.provider.send_failed", ...fields, error: adapterErrorFields(error), durationMs: Date.now() - startedAt, outcome: "retry" },
        "Provider send failed; will be retried",
      );

      return { kind: "retry", code: retryCode(error) };
    }
  } catch (error) {
    runtime.log.error({ event: "sms.delivery.crashed", error: adapterErrorFields(error), outcome: "failure" }, "SMS delivery crashed unexpectedly");

    return { kind: "retry", code: "PROVIDER_ERROR" };
  }
}
