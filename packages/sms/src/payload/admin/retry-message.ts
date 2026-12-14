import type { PayloadRequest } from "payload";

import { transition, withTransaction } from "@nexload-sdk/payload-db";

import { SmsError } from "../../core/errors.js";
import { MESSAGES_SLUG } from "../collections/messages.js";
import { isExpired, loadMessage, type MessageStatus, type StoredMessage } from "../messages/rows.js";

/**
 * Admin retry of a message that failed for good: `failed → queued` with `tries` reset and due now. Refused for a sensitive
 * message (its tokens are cleared), for a message past its `expiresAt` (the time window is gone), for an immediate send and for any other status (`INVALID_TRANSITION`); unknown id is `MESSAGE_NOT_FOUND`.
 */
export function retryMessage(req: PayloadRequest, messageId: string): Promise<{ status: MessageStatus }> {
  return withTransaction(req, async () => {
    const message = await loadMessage(req, messageId);

    if (!message) throw new SmsError("MESSAGE_NOT_FOUND", { messageId });
    if (message.sensitive === true) throw new SmsError("INVALID_TRANSITION", { messageId, reason: "sensitive" });
    // An immediate send answered a caller who is gone: queuing it again would send an SMS nobody waits for.
    if (message.mode === "immediate") throw new SmsError("INVALID_TRANSITION", { messageId, reason: "immediate" });

    // The time window is gone: queuing it again would only have the claim fail it as EXPIRED.
    if (isExpired(message, new Date())) throw new SmsError("INVALID_TRANSITION", { messageId, reason: "expired" });

    const moved = await transition<MessageStatus, StoredMessage>(req, MESSAGES_SLUG, message.id, "failed", {
      status: "queued",
      tries: 0,
      heldTries: 0,
      claims: 0,
      claimedAt: null,
      nextAttemptAt: new Date().toISOString(),
      lastError: null,
    });

    if (!moved) throw new SmsError("INVALID_TRANSITION", { messageId, reason: "not-failed" });

    return { status: moved.status };
  });
}
