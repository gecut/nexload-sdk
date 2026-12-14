import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { endLease, withTransaction } from "@nexload-sdk/payload-db";

import { isHeldRetryCode, SmsError } from "../../core/errors.js";
import { MESSAGES_SLUG } from "../collections/messages.js";
import { loadMessage, type MessageStatus, providerRef, type StoredMessage } from "../messages/rows.js";

const MAX_ERROR_LENGTH = 100;

export type ReportResult =
  | { outcome: "sent"; providerMessageId?: string; providerData?: unknown }
  | { outcome: "failed"; code: string }
  | { outcome: "retry"; code: string };

export type ReportMessageInput = { messageId: string; claimedAt: string; providerId: string; providerType: string; result: ReportResult };

export type ReportMessageOptions = { maxTries: number; baseDelayMs: number; maxHeldDelayMs: number; logger: Logger };

type Reported = { status: MessageStatus; applied: boolean; message?: StoredMessage };

/** Delay before try `tries + 1`: `baseDelayMs × 2^(tries − 1)` (30 s, 60 s, ... with the defaults). */
export function backoffMs(tries: number, baseDelayMs: number): number {
  return baseDelayMs * 2 ** Math.max(0, tries - 1);
}

/** Delay before held retry `heldTries`: the same doubling as `backoffMs`, never longer than `maxHeldDelayMs`. */
export function heldBackoffMs(heldTries: number, baseDelayMs: number, maxHeldDelayMs: number): number {
  return Math.min(maxHeldDelayMs, backoffMs(heldTries, baseDelayMs));
}

function sameInstant(a: string | null | undefined, b: string): boolean {
  return typeof a === "string" && Date.parse(a) === Date.parse(b);
}

async function apply(req: PayloadRequest, input: ReportMessageInput, options: ReportMessageOptions): Promise<Reported> {
  const message = await loadMessage(req, input.messageId);

  if (!message) throw new SmsError("MESSAGE_NOT_FOUND", { messageId: input.messageId });
  // Reported after the lease ran out and the row moved on (another worker's claim, admin retry): keep what is there.
  if (message.status !== "claimed" || !sameInstant(message.claimedAt, input.claimedAt)) return { status: message.status, applied: false };

  const { result } = input;
  const tries = message.tries + 1;
  const now = new Date();
  const provider = { provider: await providerRef(req, input.providerId), providerType: input.providerType };
  const cleared = message.sensitive === true ? { tokens: null } : {};
  let data: { status: MessageStatus } & Record<string, unknown>;

  if (result.outcome === "sent") {
    data = { status: "sent", tries, heldTries: 0, sentAt: now.toISOString(), lastError: null, providerMessageId: result.providerMessageId ?? null, providerData: result.providerData ?? null, ...provider, ...cleared };
  } else if (result.outcome === "retry" && isHeldRetryCode(result.code)) {
    // A setup problem, not this message's: wait and try again without spending a try.
    const heldTries = (message.heldTries ?? 0) + 1;

    data = { status: "queued", heldTries, claimedAt: null, nextAttemptAt: new Date(now.getTime() + heldBackoffMs(heldTries, options.baseDelayMs, options.maxHeldDelayMs)).toISOString(), lastError: result.code.slice(0, MAX_ERROR_LENGTH), ...provider };
  } else if (result.outcome === "retry" && tries < options.maxTries) {
    data = { status: "queued", tries, claimedAt: null, nextAttemptAt: new Date(now.getTime() + backoffMs(tries, options.baseDelayMs)).toISOString(), lastError: result.code.slice(0, MAX_ERROR_LENGTH), ...provider };
  } else {
    data = { status: "failed", tries, lastError: result.code.slice(0, MAX_ERROR_LENGTH), ...provider, ...cleared };
  }

  const moved = await endLease<MessageStatus, StoredMessage>(req, MESSAGES_SLUG, message.id, input.claimedAt, data);

  if (!moved) return { status: (await loadMessage(req, input.messageId))?.status ?? message.status, applied: false };

  return { status: moved.status, applied: true, message: moved };
}

/**
 * `sms.reportMessage`: the worker's result for a claimed message, in one transaction. `sent` and `failed` are final; `retry`
 * re-queues with backoff until `maxTries`, then fails. Only the current lease holder's report counts. The provider stored
 * is the one the worker reports (an admin may have switched or deleted it meanwhile).
 */
export async function reportMessage(req: PayloadRequest, input: ReportMessageInput, options: ReportMessageOptions): Promise<{ status: MessageStatus }> {
  const reported = await withTransaction(req, () => apply(req, input, options));
  const log = options.logger;
  const fields = { messageId: input.messageId, template: reported.message?.template, provider: input.providerType, tries: reported.message?.tries };

  if (!reported.applied) {
    log.debug({ event: "sms.message.report_ignored", messageId: input.messageId, status: reported.status }, "SMS report ignored: message is not claimed under this lease");
  } else if (reported.status === "sent") {
    log.info({ event: "sms.message.sent", ...fields, outcome: "success" }, "SMS sent");
  } else if (reported.status === "failed") {
    log.warn({ event: "sms.message.failed", ...fields, code: input.result.outcome === "sent" ? undefined : input.result.code, outcome: "failure" }, "SMS failed for good");
  } else if (input.result.outcome === "retry" && isHeldRetryCode(input.result.code)) {
    log.warn({ event: "sms.message.held", ...fields, code: input.result.code, heldTries: reported.message?.heldTries, outcome: "retry" }, "SMS held: the provider setup needs an admin");
  } else {
    log.debug({ event: "sms.message.retry_scheduled", ...fields, outcome: "retry" }, "SMS queued for retry");
  }

  return { status: reported.status };
}
