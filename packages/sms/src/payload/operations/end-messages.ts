import type { PayloadRequest, Where } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { claimLeases } from "@nexload-sdk/payload-db";

import { MESSAGES_SLUG } from "../collections/messages.js";
import { endClaim } from "../messages/end-claim.js";
import { endedFields, isExpired, type StoredMessage } from "../messages/rows.js";

/** Messages one call ends at most. The rest waits for the next claim. */
const END_BATCH = 100;

export type EndMessagesOptions = { now: Date; leaseCutoff: Date; claimLimit: number; logger: Logger };

/** A claimed message whose lease ran out: its worker did not report in time. */
export function leaseRanOut(leaseCutoff: Date): Where {
  return { and: [{ status: { equals: "claimed" } }, { claimedAt: { less_than: leaseCutoff.toISOString() } }] };
}

/** A failed query names its values in the message, the receptor among them. Its cause is the error of the database, which does not. */
function loggableError(error: unknown): unknown {
  return error instanceof Error && "params" in error ? (error.cause ?? new Error("A database query failed.")) : error;
}

async function endMessage(req: PayloadRequest, message: StoredMessage, { now, logger }: EndMessagesOptions): Promise<void> {
  const expired = isExpired(message, now);
  const claims = message.claims ?? 0;
  // `claims` goes back to what it was: ending a message is not a claim of a worker.
  const data = { status: "failed" as const, lastError: expired ? "EXPIRED" : "CLAIM_LIMIT", claims, ...endedFields(message) };
  const ended = await endClaim(req, message.id, now.toISOString(), data);

  if (!ended) return;

  const fields = { messageId: String(message.id), template: message.template };

  if (expired) logger.warn({ event: "sms.message.expired", ...fields, outcome: "failure" }, "SMS expired before it was sent");
  else logger.warn({ event: "sms.message.claim_limit_reached", ...fields, claims, outcome: "failure" }, "SMS failed: claimed too many times without a report");
}

/**
 * Ends messages that must not go out any more: `EXPIRED` for one past its `expiresAt` that no worker holds, `CLAIM_LIMIT` for
 * one whose lease ran out without a report when it was claimed `claimLimit` times, or once when it is sensitive. Nobody knows
 * whether a lost message was sent, and a sensitive one must not go out twice. Expiry wins when both apply. Tokens of a sensitive
 * message are cleared first, so they are gone even when the rest fails. Host hooks run for each message. One that cannot be
 * ended is logged and tried again after its lease; without adapter transactions it can already be `failed`, and stays so.
 */
export async function endMessages(req: PayloadRequest, options: EndMessagesOptions): Promise<void> {
  const { now, leaseCutoff, claimLimit, logger } = options;
  const lost = leaseRanOut(leaseCutoff);
  const found = await req.payload.find({
    collection: MESSAGES_SLUG as never,
    where: {
      and: [
        // Finished messages have no next attempt, so this keeps the query on the others.
        { nextAttemptAt: { exists: true } },
        { or: [{ status: { equals: "queued" } }, lost] },
        {
          or: [
            { expiresAt: { less_than_equal: now.toISOString() } },
            { and: [lost, { or: [{ sensitive: { equals: true } }, { claims: { greater_than_equal: claimLimit } }] }] },
          ],
        },
      ],
    },
    sort: "nextAttemptAt",
    limit: END_BATCH,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });
  const messages = found.docs as unknown as StoredMessage[];

  if (messages.length === 0) return;

  // The counter is a guard: a report that arrived since the read has reset it, so that message is not ended.
  const won = new Set(await claimLeases(req, MESSAGES_SLUG, messages, now, leaseCutoff, { counter: "claims" }));
  const failures: { messageId: string; err: unknown }[] = [];

  for (const message of messages) {
    if (!won.has(message.id)) continue;

    try {
      await endMessage(req, message, options);
    } catch (err) {
      // The others must still end, and new messages must still go out. Logged once below.
      failures.push({ messageId: String(message.id), err });
    }
  }

  if (failures.length > 0) {
    logger.error({ event: "sms.messages.end_failed", failed: failures.length, messageIds: failures.map((failure) => failure.messageId), err: loggableError(failures[0]?.err), outcome: "failure" }, "Could not end SMS messages");
  }
}
