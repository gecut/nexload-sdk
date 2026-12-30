import type { PayloadRequest } from "payload";

import { endLease } from "@nexload-sdk/payload-db";

import type { MessageStatus, StoredMessage } from "./rows.js";

import { MESSAGES_SLUG } from "../collections/messages.js";

/**
 * `endLease` for a message. When `data` clears the tokens, one conditional update clears them first, with the reason in
 * `lastError`. Without adapter transactions `endLease` commits the new status before the rest of `data`, and nothing comes
 * back to a message that stops there: without the first update it would keep its plaintext as `sent` or `failed`.
 */
export async function endClaim(
  req: PayloadRequest,
  id: string | number,
  claimedAt: string,
  data: { status: MessageStatus; lastError?: string | null } & Record<string, unknown>,
): Promise<StoredMessage | null> {
  if (data.tokens === null) {
    await req.payload.db.updateOne({
      collection: MESSAGES_SLUG as never,
      where: { and: [{ id: { equals: id } }, { status: { equals: "claimed" } }, { claimedAt: { equals: claimedAt } }] },
      // Payload sets `updatedAt` on every update; null leaves it alone.
      data: { tokens: null, lastError: data.lastError ?? null, updatedAt: null },
      req,
      options: { atomic: true },
    });
  }

  return endLease<MessageStatus, StoredMessage>(req, MESSAGES_SLUG, id, claimedAt, data);
}
