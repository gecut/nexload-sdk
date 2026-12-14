import type { Logger } from "@nexload-sdk/logger";
import type { PrivateKeyInput } from "@nexload-sdk/seal/open";

import { createOpener } from "@nexload-sdk/seal/open";

import type { SmsAdapter } from "../adapter/types.js";
import type { AnySmsTemplates, SmsMessageInput } from "../core/templates.js";

import { isSmsErrorCode, SmsError } from "../core/errors.js";
import { normalizeReceptor } from "../core/receptor.js";
import { SMS_SEAL_PURPOSE } from "../core/seal.js";
import { checkTokens, redactTokens } from "../core/templates.js";
import { adapterErrorFields, callCms, deliver, type DeliveryProvider, type SmsCmsClient, type SmsRuntime } from "./runtime.js";
import { createWorker, type SmsWorker, type SmsWorkerOptions } from "./worker.js";

export type SmsServerOptions<T extends AnySmsTemplates = AnySmsTemplates> = {
  /** Operations client for `smsContract`, sending the service token on every call. */
  cms: SmsCmsClient;
  sealPrivateKeys: PrivateKeyInput[];
  adapters: SmsAdapter[];
  /** The shared templates module; it types `sendNow`. */
  templates: T;
  logger: Logger;
  fetch?: typeof fetch;
  /** How long opened credentials stay in memory. Default 60 s. */
  credentialsTtlMs?: number;
  /** Deadline for one provider send. Default 5 s. */
  adapterTimeoutMs?: number;
  /** How long `sendNow` reuses the active provider it read. Default 10 s; switching provider takes effect after it. */
  providerCacheMs?: number;
};

export type SendNowResult = { messageId?: string };

export type SmsServer<T extends AnySmsTemplates = AnySmsTemplates> = {
  worker(options?: SmsWorkerOptions): SmsWorker;
  /** Sends now (OTP) and records the result. Throws `SmsError` when the message was not sent. */
  sendNow(input: SmsMessageInput<T>): Promise<SendNowResult>;
};

function adapterRegistry(adapters: readonly SmsAdapter[]): Map<string, SmsAdapter> {
  const registry = new Map<string, SmsAdapter>();

  for (const adapter of adapters) {
    const { type } = adapter.descriptor;

    if (registry.has(type)) throw new TypeError(`createSmsServer: duplicate adapter type "${type}".`);
    registry.set(type, adapter);
  }

  return registry;
}

function positive(name: string, value: number): number {
  if (!(value > 0)) throw new TypeError(`createSmsServer: ${name} must be positive.`);

  return value;
}

/**
 * The API side of the SMS package. It reaches CMS only through the `smsContract` operations client, opens sealed
 * credentials in memory and talks to providers through the registered adapters.
 */
export function createSmsServer<T extends AnySmsTemplates>(options: SmsServerOptions<T>): SmsServer<T> {
  // Checked at runtime: JavaScript hosts can pass anything.
  const cms = (options.cms as Partial<SmsCmsClient> | undefined)?.sms;

  if (!cms) throw new TypeError("createSmsServer requires cms.");
  if (!Array.isArray(options.adapters) || options.adapters.length === 0) throw new TypeError("createSmsServer requires at least one adapter.");

  const adapters = adapterRegistry(options.adapters);
  const templates = options.templates as Partial<AnySmsTemplates> | undefined;

  if (typeof templates?.get !== "function") throw new TypeError("createSmsServer requires templates from defineSmsTemplates.");

  const providerCacheMs = positive("providerCacheMs", options.providerCacheMs ?? 10_000);
  const runtime: SmsRuntime = {
    cms,
    adapters,
    templates: options.templates,
    credentials: createOpener({
      privateKeys: options.sealPrivateKeys,
      purpose: SMS_SEAL_PURPOSE,
      cacheTtlMs: positive("credentialsTtlMs", options.credentialsTtlMs ?? 60_000),
    }),
    log: options.logger.child({ module: "sms.server" }),
    fetch: options.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    adapterTimeoutMs: positive("adapterTimeoutMs", options.adapterTimeoutMs ?? 5_000),
  };

  let cached: { provider: DeliveryProvider; until: number } | undefined;

  /** The active provider, reused for `providerCacheMs`. Only successes are cached. */
  async function activeProvider(): Promise<DeliveryProvider> {
    if (cached && Date.now() < cached.until) return cached.provider;

    const provider = await callCms(runtime.cms.getActiveProvider({}));

    cached = { provider, until: Date.now() + providerCacheMs };

    return provider;
  }

  async function sendNow(input: SmsMessageInput<T>): Promise<SendNowResult> {
    const template = runtime.templates.get(input.template);

    if (!template) throw new SmsError("TEMPLATE_UNKNOWN", { template: input.template });

    const tokens = checkTokens(template, input.tokens);
    const receptor = normalizeReceptor(input.to);

    if (receptor === null) throw new SmsError("INVALID_RECEPTOR", { template: template.name });

    const provider = await activeProvider();
    const outcome = await deliver(runtime, provider, { template: template.name, receptor, tokens });
    const result =
      outcome.kind === "sent"
        ? { outcome: "sent" as const, ...(outcome.messageId === undefined ? {} : { providerMessageId: outcome.messageId }), ...(outcome.providerData === undefined ? {} : { providerData: outcome.providerData }) }
        : { outcome: "failed" as const, code: outcome.code };

    try {
      await callCms(
        runtime.cms.recordImmediate({
          template: template.name,
          receptor,
          tokens: template.sensitive ? redactTokens(tokens) : tokens,
          providerId: provider.providerId,
          providerType: provider.providerType,
          result,
        }),
      );
    } catch (error) {
      // The send already happened: a missing log row must not fail it.
      runtime.log.error({ event: "sms.immediate.record_failed", template: template.name, ...adapterErrorFields(error), outcome: "failure" }, "Could not record the immediate SMS");
    }

    if (outcome.kind === "sent") return outcome.messageId === undefined ? {} : { messageId: outcome.messageId };

    const { code } = outcome;

    if (isSmsErrorCode(code)) throw new SmsError(code, { template: template.name });

    throw new SmsError("PROVIDER_ERROR", { template: template.name, providerCode: code });
  }

  const worker = createWorker(runtime);

  return { worker, sendNow };
}
