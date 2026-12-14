import type { PayloadRequest } from "payload";

import { claimLease } from "@nexload-sdk/payload-db";

import { MESSAGES_SLUG } from "../collections/messages.js";
import { type ActiveProvider, readActiveProvider, type StoredMessage } from "../messages/rows.js";

export type ClaimedMessage = { messageId: string; template: string; receptor: string; tokens: Record<string, string>; tries: number; claimedAt: string };

function readTokens(value: unknown): Record<string, string> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};

  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

/**
 * `sms.claimMessages`: up to `limit` messages that are `queued` and due (`nextAttemptAt` passed), or `claimed` with a
 * lease older than `leaseMs`, oldest first, each claimed with a conditional update so two workers never hold one row.
 * Returns the active provider once; without one nothing is claimed.
 */
export async function claimMessages(req: PayloadRequest, input: { limit: number; leaseMs: number }): Promise<{ provider: ActiveProvider | null; messages: ClaimedMessage[] }> {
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

  for (const message of candidates.docs as unknown as StoredMessage[]) {
    // Losing a claim means another worker took the message: skip it.
    if (!(await claimLease(req, MESSAGES_SLUG, message.id, now, leaseCutoff))) continue;
    messages.push({
      messageId: String(message.id),
      template: message.template,
      receptor: message.receptor,
      tokens: readTokens(message.tokens),
      tries: message.tries,
      claimedAt: now.toISOString(),
    });
  }

  return { provider, messages };
}
