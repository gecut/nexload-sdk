import type { Logger } from "@nexload-sdk/logger";
import type { PrivateKeyInput } from "@nexload-sdk/seal/open";

import { createOpener } from "@nexload-sdk/seal/open";

import type { SmsAdapter } from "../adapter/types.js";
import type { AnySmsTemplates, SmsMessageInput } from "../core/templates.js";

import { isSmsErrorCode, SmsError } from "../core/errors.js";
import { normalizeReceptor } from "../core/receptor.js";
import { SMS_SEAL_PURPOSE } from "../core/seal.js";
import { checkTokens, redactTokens } from "../core/templates.js";
import { createActiveProvider } from "./active-provider.js";
import { createImmediateLog } from "./record-immediate.js";
import { createCallCms, deliver, immediateResult, MAX_TIMER_MS, type SmsCmsClient, type SmsRuntime } from "./runtime.js";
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
  /**
   * Deadline for one call to CMS. Default 10 s. A call past it is aborted and rejects with an error named `TimeoutError`; CMS
   * may still have done its part.
   */
  cmsTimeoutMs?: number;
  /**
   * How long `sendNow` waits until CMS stored the record of the send. Default 1 s. A slower write goes on in the background:
   * call `flush()` before the process ends. `0` does not wait, `Infinity` waits until the write ends.
   */
  recordWaitMs?: number;
};

export type SendNowResult = { messageId?: string };

export type SmsServer<T extends AnySmsTemplates = AnySmsTemplates> = {
  /**
   * Creates a new queue worker. Keep one for the whole process, also when a scheduler calls `tick()`, and call `stop()` before
   * the process ends. The worker holds the results that CMS did not take, so a new one does not know them: their messages may
   * be sent again.
   */
  worker(options?: SmsWorkerOptions): SmsWorker;
  /** Sends now (OTP) and records the result. Throws `SmsError` when the message was not sent. */
  sendNow(input: SmsMessageInput<T>): Promise<SendNowResult>;
  /**
   * Resolves when every record that `sendNow` left behind (see `recordWaitMs`) is stored or has failed, after `cmsTimeoutMs` at
   * the latest. Never rejects. Call it at shutdown, once the running `sendNow` calls have answered.
   */
  flush(): Promise<void>;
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

function timeout(name: string, value: number): number {
  if (!Number.isFinite(value) || value <= 0 || value > MAX_TIMER_MS) {
    throw new TypeError(`createSmsServer: ${name} must be a number of milliseconds above 0 and at most ${MAX_TIMER_MS}.`);
  }

  return value;
}

function recordWait(value: number): number {
  return value === 0 || value === Infinity ? value : timeout("recordWaitMs (when it is not 0 or Infinity)", value);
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
    adapterTimeoutMs: timeout("adapterTimeoutMs", options.adapterTimeoutMs ?? 5_000),
    callCms: createCallCms(timeout("cmsTimeoutMs", options.cmsTimeoutMs ?? 10_000)),
  };
  const activeProvider = createActiveProvider(runtime, positive("providerCacheMs", options.providerCacheMs ?? 10_000));
  const immediateLog = createImmediateLog(runtime, recordWait(options.recordWaitMs ?? 1_000));

  async function sendNow(input: SmsMessageInput<T>): Promise<SendNowResult> {
    const template = runtime.templates.get(input.template);

    if (!template) throw new SmsError("TEMPLATE_UNKNOWN", { template: input.template });

    const tokens = checkTokens(template, input.tokens);
    const receptor = normalizeReceptor(input.to);

    if (receptor === null) throw new SmsError("INVALID_RECEPTOR", { template: template.name });

    const provider = await activeProvider();
    const outcome = await deliver(runtime, provider, { template: template.name, receptor, tokens });

    await immediateLog.record({
      template: template.name,
      receptor,
      tokens: template.sensitive ? redactTokens(tokens) : tokens,
      providerId: provider.providerId,
      providerType: provider.providerType,
      result: immediateResult(outcome),
    });

    if (outcome.kind === "sent") return outcome.messageId === undefined ? {} : { messageId: outcome.messageId };

    const { code } = outcome;

    if (isSmsErrorCode(code)) throw new SmsError(code, { template: template.name });

    throw new SmsError("PROVIDER_ERROR", { template: template.name, providerCode: code });
  }

  const worker = createWorker(runtime);

  return { worker, sendNow, flush: immediateLog.flush };
}
