import type { PayloadRequest } from "payload";

import { SmsError } from "../../core/errors.js";
import { normalizeReceptor } from "../../core/receptor.js";
import { type AnySmsTemplates, checkTokens, type RegisteredSmsTemplates, type SmsMessageInput } from "../../core/templates.js";
import { MESSAGES_SLUG } from "../collections/messages.js";
import { insertOnce } from "./insert-once.js";
import { smsRuntime } from "./runtime.js";

export type EnqueueSmsOptions = {
  /**
   * 1 to 200 characters. A second call with the same key queues nothing. A key is taken as long as its message exists, also
   * when that message failed, and the content of the two messages is not compared. Administrators can read it, so put no secret in it.
   */
  idempotencyKey?: string;
};

/** `duplicate`: the message `id` already has the idempotency key. */
export type EnqueueSmsResult = { queued: true; id: string } | { queued: false; reason: "invalid-receptor" } | { queued: false; reason: "duplicate"; id: string };

const MAX_KEY_LENGTH = 200;

function readKey({ idempotencyKey }: EnqueueSmsOptions): string | undefined {
  if (idempotencyKey === undefined) return undefined;
  if (typeof idempotencyKey !== "string" || idempotencyKey === "" || idempotencyKey.length > MAX_KEY_LENGTH) {
    throw new TypeError(`enqueueSms: idempotencyKey must be a string of 1 to ${MAX_KEY_LENGTH} characters.`);
  }

  return idempotencyKey;
}

/** Stores the message. With a key that another message has, it stores nothing and returns the id of that message. */
async function storeMessage(req: PayloadRequest, data: Record<string, unknown>, idempotencyKey: string | undefined): Promise<{ id: string | number; created: boolean }> {
  if (idempotencyKey !== undefined) return insertOnce(req, { ...data, idempotencyKey });

  const doc = (await req.payload.create({ collection: MESSAGES_SLUG as never, data: data as never, req, overrideAccess: true, depth: 0 })) as unknown as { id: string | number };

  return { id: doc.id, created: true };
}

/**
 * Queues an SMS on `req`'s transaction, like payment's `queueTask`: when the surrounding write rolls back, the row never
 * exists, so no SMS goes out for it. API's worker sends it. Throws `TEMPLATE_UNKNOWN` / `INVALID_TOKENS`; a receptor
 * that is not an Iranian mobile number is returned as `{ queued: false }`.
 *
 * With `idempotencyKey` a repeated call returns `{ queued: false, reason: "duplicate", id }` and the transaction stays usable. On
 * Postgres it waits for another open transaction that queued the key: when that one rolls back, this call queues the message.
 * Such a message is written by the database directly, without the hooks, field defaults and validation of Payload. So a field that
 * a host added to `sms-messages` stays empty unless the database has a default for it. When that field is required, the insert
 * fails, which on Postgres also ends the transaction of `req`.
 */
export async function enqueueSms<T extends AnySmsTemplates = RegisteredSmsTemplates>(req: PayloadRequest, input: SmsMessageInput<T>, options: EnqueueSmsOptions = {}): Promise<EnqueueSmsResult> {
  const idempotencyKey = readKey(options);
  const { templates, logger } = smsRuntime(req, "enqueueSms");
  const template = templates.get(input.template);

  if (!template) throw new SmsError("TEMPLATE_UNKNOWN", { template: input.template });

  const tokens = checkTokens(template, input.tokens);
  const receptor = normalizeReceptor(input.to);

  if (receptor === null) {
    logger.debug({ event: "sms.message.receptor_rejected", template: template.name }, "SMS not queued: receptor is not a valid mobile number");

    return { queued: false, reason: "invalid-receptor" };
  }

  const now = Date.now();
  const data = { template: template.name, receptor, tokens, sensitive: template.sensitive, mode: "queued", status: "queued", tries: 0, nextAttemptAt: new Date(now).toISOString(), expiresAt: template.ttlMs === null ? null : new Date(now + template.ttlMs).toISOString() };
  const { id: storedId, created } = await storeMessage(req, data, idempotencyKey);
  const id = String(storedId);

  if (!created) {
    logger.debug({ event: "sms.message.duplicate_skipped", messageId: id, template: template.name }, "SMS not queued: a message with this idempotency key exists");

    return { queued: false, reason: "duplicate", id };
  }

  logger.debug({ event: "sms.message.queued", messageId: id, template: template.name }, "SMS queued");

  return { queued: true, id };
}
