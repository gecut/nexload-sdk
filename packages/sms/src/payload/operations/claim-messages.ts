import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { claimLeases } from "@nexload-sdk/payload-db";

import { MESSAGES_SLUG } from "../collections/messages.js";
import { type ActiveProvider, readActiveProvider, type StoredMessage } from "../messages/rows.js";
import { endMessages, leaseRanOut } from "./end-messages.js";

export type ClaimedMessage = { messageId: string; template: string; receptor: string; tokens: Record<string, string>; claimedAt: string; expiresInMs?: number };

export type ClaimMessagesOptions = { maxTries: number; logger: Logger };

/** Claims beyond `maxTries` a message may take without a report (crashes, lost reports) before it fails with `CLAIM_LIMIT`. */
export const MAX_CLAIM_OVERRUN = 5;

function readTokens(value: unknown): Record<string, string> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};

  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

/** Messages a worker may send now: due, or claimed with a lease that ran out. A sensitive one that was claimed goes out again only after a report. */
async function findCandidates(req: PayloadRequest, limit: number, now: Date, leaseCutoff: Date, claimLimit: number): Promise<StoredMessage[]> {
  const found = await req.payload.find({
    collection: MESSAGES_SLUG as never,
    where: {
      and: [
        {
          or: [
            { and: [{ status: { equals: "queued" } }, { nextAttemptAt: { less_than_equal: now.toISOString() } }] },
            { and: [leaseRanOut(leaseCutoff), { sensitive: { not_equals: true } }, { claims: { less_than: claimLimit } }] },
          ],
        },
        // `endMessages` ends a bounded number, so expired messages can be left.
        { or: [{ expiresAt: { exists: false } }, { expiresAt: { greater_than: now.toISOString() } }] },
      ],
    },
    sort: "nextAttemptAt",
    limit,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return found.docs as unknown as StoredMessage[];
}

/**
 * `sms.claimMessages`: ends the messages that must not go out any more (`endMessages`), also without an active provider. Then
 * it claims up to `limit` messages that are `queued` and due, or `claimed` with a lease older than `leaseMs`, in the order of
 * `nextAttemptAt`, in one conditional update, so two workers never hold one row. Returns the active provider once; without one
 * nothing is claimed. Each claim counts in `claims`, which a report resets: a message whose reports never arrive stops being
 * sent after `maxTries + MAX_CLAIM_OVERRUN` claims, a sensitive one after its first.
 */
export async function claimMessages(req: PayloadRequest, input: { limit: number; leaseMs: number }, options: ClaimMessagesOptions): Promise<{ provider: ActiveProvider | null; messages: ClaimedMessage[] }> {
  const now = new Date();
  const leaseCutoff = new Date(now.getTime() - input.leaseMs);
  const claimLimit = options.maxTries + MAX_CLAIM_OVERRUN;

  await endMessages(req, { now, leaseCutoff, claimLimit, logger: options.logger });

  const provider = await readActiveProvider(req);

  if (!provider) return { provider: null, messages: [] };

  const candidates = await findCandidates(req, input.limit, now, leaseCutoff, claimLimit);
  // Losing a claim means that another worker took the message: skip it.
  const won = new Set(await claimLeases(req, MESSAGES_SLUG, candidates, now, leaseCutoff, { counter: "claims" }));
  const messages = candidates
    .filter((message) => won.has(message.id))
    .map((message) => ({
      messageId: String(message.id),
      template: message.template,
      receptor: message.receptor,
      tokens: readTokens(message.tokens),
      claimedAt: now.toISOString(),
      ...(message.expiresAt ? { expiresInMs: Date.parse(message.expiresAt) - now.getTime() } : {}),
    }));

  return { provider, messages };
}
