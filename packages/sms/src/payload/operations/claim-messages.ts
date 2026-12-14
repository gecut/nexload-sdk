import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { claimLease, endLease } from "@nexload-sdk/payload-db";

import { MESSAGES_SLUG } from "../collections/messages.js";
import { type ActiveProvider, isExpired, type MessageStatus, readActiveProvider, type StoredMessage } from "../messages/rows.js";

export type ClaimedMessage = { messageId: string; template: string; receptor: string; tokens: Record<string, string>; claimedAt: string };

export type ClaimMessagesOptions = { maxTries: number; logger: Logger };

/** Claims beyond `maxTries` a message may take without a report (crashes, lost reports) before it fails with `CLAIM_LIMIT`. */
export const MAX_CLAIM_OVERRUN = 5;

function readTokens(value: unknown): Record<string, string> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};

  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

/**
 * `sms.claimMessages`: up to `limit` messages that are `queued` and due (`nextAttemptAt` passed), or `claimed` with a
 * lease older than `leaseMs`, oldest first, each claimed with a conditional update so two workers never hold one row.
 * Returns the active provider once; without one nothing is claimed. Each claim counts in `claims`, which a report resets: a
 * message whose reports never arrive (the same failure every time) stops being sent after `maxTries + MAX_CLAIM_OVERRUN`
 * claims and ends as `failed` with `CLAIM_LIMIT`. A message past its `expiresAt` ends as `failed` with `EXPIRED` the same way and is never returned.
 */
export async function claimMessages(req: PayloadRequest, input: { limit: number; leaseMs: number }, options: ClaimMessagesOptions): Promise<{ provider: ActiveProvider | null; messages: ClaimedMessage[] }> {
  const provider = await readActiveProvider(req);

  if (!provider) return { provider: null, messages: [] };

  const now = new Date();
  const leaseCutoff = new Date(now.getTime() - input.leaseMs);
  const candidates = await req.payload.find({
    collection: MESSAGES_SLUG as never,
    where: {
      or: [
        { and: [{ status: { equals: "queued" } }, { nextAttemptAt: { less_than_equal: now.toISOString() } }] },
        { and: [{ status: { equals: "claimed" } }, { claimedAt: { less_than: leaseCutoff.toISOString() } }] },
      ],
    },
    sort: "createdAt",
    limit: input.limit,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });
  const messages: ClaimedMessage[] = [];
  const claimLimit = options.maxTries + MAX_CLAIM_OVERRUN;

  for (const message of candidates.docs as unknown as StoredMessage[]) {
    // Losing a claim means another worker took the message: skip it.
    if (!(await claimLease(req, MESSAGES_SLUG, message.id, now, leaseCutoff))) continue;

    const claims = message.claims ?? 0;

    if (isExpired(message, now)) {
      // Too late to be worth sending (an OTP the user has given up on): fail it in the write that ends our claim, tokens cleared.
      const expired = await endLease<MessageStatus, StoredMessage>(req, MESSAGES_SLUG, message.id, now.toISOString(), { status: "failed", lastError: "EXPIRED", ...(message.sensitive === true ? { tokens: null } : {}) });

      if (expired) options.logger.warn({ event: "sms.message.expired", messageId: String(message.id), template: message.template, outcome: "failure" }, "SMS expired before it was sent");
      continue;
    }

    if (claims >= claimLimit) {
      // The claim is ours, so only we end it: the row fails instead of going out again.
      const failed = await endLease<MessageStatus, StoredMessage>(req, MESSAGES_SLUG, message.id, now.toISOString(), { status: "failed", lastError: "CLAIM_LIMIT", ...(message.sensitive === true ? { tokens: null } : {}) });

      if (failed) options.logger.warn({ event: "sms.message.claim_limit_reached", messageId: String(message.id), template: message.template, claims, outcome: "failure" }, "SMS failed: claimed too many times without a report");
      continue;
    }

    await req.payload.update({ collection: MESSAGES_SLUG as never, id: message.id, data: { claims: claims + 1 } as never, req, overrideAccess: true, depth: 0 });
    messages.push({
      messageId: String(message.id),
      template: message.template,
      receptor: message.receptor,
      tokens: readTokens(message.tokens),
      claimedAt: now.toISOString(),
    });
  }

  return { provider, messages };
}
