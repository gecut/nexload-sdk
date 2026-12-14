import type { PayloadRequest } from "payload";

import { SmsError } from "../../core/errors.js";
import { normalizeReceptor } from "../../core/receptor.js";
import { type AnySmsTemplates, checkTokens, type RegisteredSmsTemplates, type SmsMessageInput } from "../../core/templates.js";
import { MESSAGES_SLUG } from "../collections/messages.js";
import { smsRuntime } from "./runtime.js";

export type EnqueueSmsResult = { queued: true; id: string } | { queued: false; reason: "invalid-receptor" };

/**
 * Queues an SMS on `req`'s transaction, like payment's `queueTask`: when the surrounding write rolls back, the row never
 * exists, so no SMS goes out for it. API's worker sends it. Throws `TEMPLATE_UNKNOWN` / `INVALID_TOKENS`; a receptor
 * that is not an Iranian mobile number is returned as `{ queued: false }`.
 */
export async function enqueueSms<T extends AnySmsTemplates = RegisteredSmsTemplates>(req: PayloadRequest, input: SmsMessageInput<T>): Promise<EnqueueSmsResult> {
  const { templates, logger } = smsRuntime(req);
  const template = templates.get(input.template);

  if (!template) throw new SmsError("TEMPLATE_UNKNOWN", { template: input.template });

  const tokens = checkTokens(template, input.tokens);
  const receptor = normalizeReceptor(input.to);

  if (receptor === null) {
    logger.debug({ event: "sms.message.receptor_rejected", template: template.name }, "SMS not queued: receptor is not a valid mobile number");

    return { queued: false, reason: "invalid-receptor" };
  }

  const now = Date.now();
  const doc = (await req.payload.create({
    collection: MESSAGES_SLUG as never,
    data: { template: template.name, receptor, tokens, sensitive: template.sensitive, mode: "queued", status: "queued", tries: 0, nextAttemptAt: new Date(now).toISOString(), expiresAt: template.ttlMs === null ? null : new Date(now + template.ttlMs).toISOString() } as never,
    req,
    overrideAccess: true,
    depth: 0,
  })) as unknown as { id: string | number };

  logger.debug({ event: "sms.message.queued", messageId: String(doc.id), template: template.name }, "SMS queued");

  return { queued: true, id: String(doc.id) };
}
