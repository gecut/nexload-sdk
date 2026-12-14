import type { Logger } from "@nexload-sdk/logger";
import type { InferOperationsClient } from "@nexload-sdk/payload-operations/client";
import type { Opener } from "@nexload-sdk/seal/open";

import { isSealError } from "@nexload-sdk/seal/open";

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
};

export type DeliveryProvider = { providerId: string; providerType: string; sender?: string | undefined; sealedCredentials: string | null };

export type SendOutcome = { kind: "sent"; messageId?: string; providerData?: unknown } | { kind: "failed"; code: string } | { kind: "retry"; code: string };

/**
 * A defined CMS operation error carries an SMS error code; it becomes an `SmsError` so hosts
 * handle one error type. Anything else (network, undefined server errors) is returned unchanged.
 */
export function toSmsError(error: unknown): unknown {
  if (isSmsError(error) || !(error instanceof Error)) return error;

  const { code, defined } = error as { code?: unknown; defined?: unknown };

  if (defined === true && typeof code === "string" && Object.hasOwn(smsErrorMessagesFa, code)) {
    return new SmsError(code as SmsErrorCode, undefined, { cause: error });
  }

  return error;
}

/**
 * The only parts of an adapter error that may be logged: its name and, when it is a short
 * upper-case code, its `code`. An adapter error's message, cause or attached payload can quote
 * credentials or provider data, so the raw error never reaches the log.
 */
export function adapterErrorFields(error: unknown): { name: string; code?: string } {
  if (!(error instanceof Error)) return { name: typeof error };

  const code = (error as { code?: unknown }).code;

  return { name: error.name, ...(typeof code === "string" && /^[A-Z][A-Z0-9_]{1,99}$/.test(code) ? { code } : {}) };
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

/** Awaits a CMS operation, translating its defined errors to `SmsError`. */
export async function callCms<T>(operation: Promise<T>): Promise<T> {
  try {
    return await operation;
  } catch (error) {
    // Translate and rethrow; the caller decides whether and how to log.
    throw toSmsError(error);
  }
}

/**
 * Runs `run` with an `AbortSignal` that fires after `ms` and rejects with `PROVIDER_TIMEOUT` at that
 * moment, even if the adapter ignores the signal.
 */
export function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const signal = AbortSignal.timeout(ms);

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new SmsError("PROVIDER_TIMEOUT", { timeoutMs: ms }));

    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve()
      .then(() => run(signal))
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", onAbort));
  });
}

export function isTimeout(error: unknown): boolean {
  if (isSmsError(error)) return error.code === "PROVIDER_TIMEOUT";

  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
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
export async function credentialsFor(runtime: SmsRuntime, adapter: SmsAdapter, sealed: string | null): Promise<Record<string, unknown>> {
  if (sealed === null) throw new SmsError("INVALID_CREDENTIALS", { reason: "missing" });

  let opened: unknown;

  try {
    opened = await runtime.credentials.open(sealed);
  } catch (error) {
    // The seal error is dropped on purpose (no cause): it stays off logs and responses.
    if (isSealError(error)) throw new SmsError(error.code === "SEAL_KEY_UNKNOWN" ? "SEAL_KEY_UNKNOWN" : "SEAL_INVALID");

    throw error;
  }

  const parsed = adapter.descriptor.credentials.safeParse(opened);

  if (!parsed.success) throw new SmsError("INVALID_CREDENTIALS", { reason: "schema" });

  return parsed.data as Record<string, unknown>;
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
