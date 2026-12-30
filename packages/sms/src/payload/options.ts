import type { PayloadRequest } from "payload";

import type { CMSOperationSettledEvent } from "@nexload-sdk/payload-operations/server";

import { type Logger, logger as rootLogger } from "@nexload-sdk/logger";
import { createSealer } from "@nexload-sdk/seal";

import type { AnySmsAdapterDescriptor } from "../adapter/types.js";
import type { AnySmsTemplates } from "../core/templates.js";
import type { SmsRetention } from "./messages/runtime.js";

import { SMS_SEAL_PURPOSE } from "../core/seal.js";

export type SmsPluginOptions = {
  /** SPKI PEM of the API's seal public key (the same `NEXLOAD_SEAL_PUBLIC_KEY` payment uses). */
  sealPublicKey: string;
  /** Shared secret API sends as `Authorization: Bearer <serviceToken>`. At least 32 characters. */
  serviceToken: string;
  /** Decides who is an SMS admin. There is no default. */
  isAdmin: (req: PayloadRequest) => boolean;
  /** Provider descriptors offered in the panel. */
  providerTypes: readonly AnySmsAdapterDescriptor[];
  /** The shared templates module (`defineSmsTemplates`). */
  templates: AnySmsTemplates;
  /**
   * Default 3 tries (at most 20), 30 s base delay doubling per try up to `maxDelayMs` (default 10 min). A retry caused by the provider setup (account, credentials, seal key,
   * mapping) is held instead: it does not spend a try and waits with the same backoff, capped at `maxHeldDelayMs` (default 10 min).
   */
  retry?: { maxTries?: number; baseDelayMs?: number; maxDelayMs?: number; maxHeldDelayMs?: number };
  /**
   * How long `sent` and `failed` messages stay after their last change, in milliseconds. `purgeSmsMessages` deletes older ones
   * when the host calls it. There is no default: without a time a message is kept. Keep at least the time in which an
   * idempotency key can come again, and the window of any count that the host makes over `sms-messages`.
   */
  retention?: SmsRetention;
  /** Called once for each call of an operation, also for a refused one, as `onSettled` of `createPayloadEndpoints`. */
  onSettled?: (event: CMSOperationSettledEvent) => Promise<void> | void;
  /** `false` keeps unexpected failures of an operation out of Payload's log; it needs `onSettled`. As `logFailures` of `createPayloadEndpoints`. */
  logFailures?: boolean;
  logger?: Logger;
};

export type ResolvedSmsOptions = Readonly<{
  sealPublicKey: string;
  serviceToken: string;
  isAdmin: (req: PayloadRequest) => boolean;
  providerTypes: readonly AnySmsAdapterDescriptor[];
  templates: AnySmsTemplates;
  maxTries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  maxHeldDelayMs: number;
  retention?: SmsRetention;
  logger: Logger;
}>;

const DEFAULT_MAX_TRIES = 3;
const DEFAULT_BASE_DELAY_MS = 30_000;
const DEFAULT_MAX_DELAY_MS = 600_000;
const DEFAULT_MAX_HELD_DELAY_MS = 600_000;
const MAX_TRIES_LIMIT = 20;
const MIN_SERVICE_TOKEN_LENGTH = 32;

/** A copy with only the known times. A setting that would delete nothing, or everything at once, is a mistake of the host. */
function readRetention({ sentMs, failedMs }: SmsRetention): SmsRetention {
  if (sentMs === undefined && failedMs === undefined) throw new TypeError("smsPlugin: retention requires sentMs or failedMs.");

  for (const [name, ms] of Object.entries({ sentMs, failedMs })) {
    if (ms !== undefined && (!Number.isInteger(ms) || ms <= 0)) throw new TypeError(`smsPlugin: retention.${name} must be a whole number of milliseconds above 0.`);
  }

  return { sentMs, failedMs };
}

/** Validates plugin options at config time and fills in defaults. Throws `TypeError` on misconfiguration. */
export function resolveSmsOptions(options: SmsPluginOptions): ResolvedSmsOptions {
  const { sealPublicKey, serviceToken, isAdmin, providerTypes, templates } = options;

  if (typeof isAdmin !== "function") throw new TypeError("smsPlugin requires isAdmin.");
  if (typeof serviceToken !== "string" || serviceToken.length < MIN_SERVICE_TOKEN_LENGTH) {
    throw new TypeError(`smsPlugin requires a serviceToken of at least ${MIN_SERVICE_TOKEN_LENGTH} characters.`);
  }

  try {
    createSealer({ publicKey: sealPublicKey, purpose: SMS_SEAL_PURPOSE });
  } catch {
    // The seal error is dropped on purpose: the value is key material.
    throw new TypeError("smsPlugin: sealPublicKey must be an SPKI PEM public key.");
  }

  if (!Array.isArray(providerTypes) || providerTypes.length === 0) throw new TypeError("smsPlugin requires at least one provider type.");

  const types = new Set<string>();

  for (const descriptor of providerTypes) {
    if (types.has(descriptor.type)) throw new TypeError(`smsPlugin: duplicate provider type "${descriptor.type}".`);
    types.add(descriptor.type);
  }

  // Checked at runtime: JavaScript hosts can pass anything.
  const candidate = templates as Partial<AnySmsTemplates> | undefined;

  if (typeof candidate?.get !== "function" || typeof candidate.unmappedFor !== "function") {
    throw new TypeError("smsPlugin requires templates from defineSmsTemplates.");
  }

  const maxTries = options.retry?.maxTries ?? DEFAULT_MAX_TRIES;
  const baseDelayMs = options.retry?.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;

  if (!Number.isInteger(maxTries) || maxTries < 1 || maxTries > MAX_TRIES_LIMIT) throw new TypeError(`smsPlugin: retry.maxTries must be a whole number from 1 to ${MAX_TRIES_LIMIT}.`);
  if (!(baseDelayMs > 0)) throw new TypeError("smsPlugin: retry.baseDelayMs must be positive.");

  const maxDelayMs = options.retry?.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;

  if (!(maxDelayMs >= baseDelayMs)) throw new TypeError("smsPlugin: retry.maxDelayMs must be at least retry.baseDelayMs.");

  const maxHeldDelayMs = options.retry?.maxHeldDelayMs ?? DEFAULT_MAX_HELD_DELAY_MS;

  if (!(maxHeldDelayMs >= baseDelayMs)) throw new TypeError("smsPlugin: retry.maxHeldDelayMs must be at least retry.baseDelayMs.");

  return Object.freeze({
    sealPublicKey,
    serviceToken,
    isAdmin,
    providerTypes: [...providerTypes],
    templates,
    maxTries,
    baseDelayMs,
    maxDelayMs,
    maxHeldDelayMs,
    retention: options.retention === undefined ? undefined : readRetention(options.retention),
    logger: (options.logger ?? rootLogger).child({ module: "sms.payload" }),
  });
}
