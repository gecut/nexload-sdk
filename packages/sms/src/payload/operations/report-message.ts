import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { endLease, withTransaction } from "@nexload-sdk/payload-db";
import { sameInstant } from "@nexload-sdk/plugin-kit/cms";

import { isHeldRetryCode, SmsError } from "../../core/errors.js";
import { MESSAGES_SLUG } from "../collections/messages.js";
import { endedFields, loadMessage, type MessageStatus, providerRef, type StoredMessage } from "../messages/rows.js";

const MAX_ERROR_LENGTH = 100;

export type ReportResult =
  | { outcome: "sent"; providerMessageId?: string; providerData?: unknown }
  | { outcome: "failed"; code: string }
  | { outcome: "retry"; code: string }
  | { outcome: "released" };

export type ReportMessageInput = { messageId: string; claimedAt: string; providerId: string; providerType: string; result: ReportResult };

export type ReportMessageOptions = { maxTries: number; baseDelayMs: number; maxDelayMs: number; maxHeldDelayMs: number; logger: Logger };

type Reported = { status: MessageStatus; applied: boolean; message?: StoredMessage };

/** Delay before try `tries + 1`: `baseDelayMs × 2^(tries − 1)` (30 s, 60 s, ... with the defaults), never longer than `maxDelayMs`. */
export function backoffMs(tries: number, baseDelayMs: number, maxDelayMs: number): number {
  return Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, tries - 1));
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
  const ended = endedFields(message);
  const fits = (at: number): boolean => message.expiresAt === null || message.expiresAt === undefined || at <= Date.parse(message.expiresAt);
  const requeued = (at: number) => ({ claims: 0, claimedAt: null, nextAttemptAt: new Date(at).toISOString() });
  let data: { status: MessageStatus } & Record<string, unknown>;

  if (result.outcome === "sent") {
    data = { status: "sent", tries, heldTries: 0, sentAt: now.toISOString(), lastError: null, providerMessageId: result.providerMessageId ?? null, providerData: result.providerData ?? null, ...provider, ...ended };
  } else if (result.outcome === "released") {
    // The worker did not try to send it: only the claim is undone.
    data = fits(now.getTime()) ? { status: "queued", ...requeued(now.getTime()) } : { status: "failed", lastError: "EXPIRED", ...ended };
  } else if (result.outcome === "retry" && isHeldRetryCode(result.code)) {
    // A setup problem, not this message's: wait and try again without spending a try.
    const heldTries = (message.heldTries ?? 0) + 1;
    const nextAt = now.getTime() + backoffMs(heldTries, options.baseDelayMs, options.maxHeldDelayMs);

    data = fits(nextAt)
      ? { status: "queued", heldTries, ...requeued(nextAt), lastError: result.code.slice(0, MAX_ERROR_LENGTH), ...provider }
      : { status: "failed", lastError: "EXPIRED", ...provider, ...ended };
  } else if (result.outcome === "retry" && tries < options.maxTries) {
    const nextAt = now.getTime() + backoffMs(tries, options.baseDelayMs, options.maxDelayMs);

    // The next attempt would land after the message is worth sending: fail it now instead of waiting to be failed at the claim.
    data = fits(nextAt)
      ? { status: "queued", tries, ...requeued(nextAt), lastError: result.code.slice(0, MAX_ERROR_LENGTH), ...provider }
      : { status: "failed", tries, lastError: "EXPIRED", ...provider, ...ended };
  } else {
    data = { status: "failed", tries, lastError: result.code.slice(0, MAX_ERROR_LENGTH), ...provider, ...ended };
  }

  const moved = await endLease<MessageStatus, StoredMessage>(req, MESSAGES_SLUG, message.id, input.claimedAt, data);

  if (!moved) return { status: (await loadMessage(req, input.messageId))?.status ?? message.status, applied: false };

  return { status: moved.status, applied: true, message: moved };
}

/**
 * `sms.reportMessage`: the worker's result for a claimed message, in one transaction. `sent` and `failed` are final; `retry`
 * re-queues with backoff until `maxTries`, then fails; `released` re-queues at once and spends no try. Only the current lease holder's report counts. The provider stored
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
    log.warn({ event: "sms.message.failed", ...fields, code: reported.message?.lastError ?? ("code" in input.result ? input.result.code : undefined), outcome: "failure" }, "SMS failed for good");
  } else if (input.result.outcome === "retry" && isHeldRetryCode(input.result.code)) {
    log.warn({ event: "sms.message.held", ...fields, code: input.result.code, heldTries: reported.message?.heldTries, outcome: "retry" }, "SMS held: the provider setup needs an admin");
  } else if (input.result.outcome === "released") {
    log.debug({ event: "sms.message.released", ...fields }, "SMS queued again: the worker did not try to send it");
  } else {
    log.debug({ event: "sms.message.retry_scheduled", ...fields, outcome: "retry" }, "SMS queued for retry");
  }

  return { status: reported.status };
}
