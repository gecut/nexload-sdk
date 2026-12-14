import type { PayloadRequest } from "payload";

import { SmsError } from "../../core/errors.js";
import { normalizeReceptor } from "../../core/receptor.js";
import { type AnySmsTemplates, redactTokens } from "../../core/templates.js";
import { MESSAGES_SLUG } from "../collections/messages.js";
import { providerRef } from "../messages/rows.js";

const MAX_ERROR_LENGTH = 100;

export type RecordImmediateInput = {
  template: string;
  receptor: string;
  tokens: Record<string, string>;
  providerId: string;
  providerType: string;
  result: { outcome: "sent"; providerMessageId?: string; providerData?: unknown } | { outcome: "failed"; code: string };
};

/** `sms.recordImmediate`: logs an immediate send (OTP) as `sent` or `failed`. Tokens of a sensitive template are stored redacted. */
export async function recordImmediate(req: PayloadRequest, input: RecordImmediateInput, options: { templates: AnySmsTemplates }): Promise<{ messageId: string }> {
  const template = options.templates.get(input.template);

  if (!template) throw new SmsError("TEMPLATE_UNKNOWN", { template: input.template });

  const receptor = normalizeReceptor(input.receptor);

  if (receptor === null) throw new SmsError("INVALID_RECEPTOR", { template: template.name });

  const { result } = input;
  const outcome =
    result.outcome === "sent"
      ? { status: "sent", sentAt: new Date().toISOString(), providerMessageId: result.providerMessageId ?? null, providerData: result.providerData ?? null }
      : { status: "failed", lastError: result.code.slice(0, MAX_ERROR_LENGTH) };
  const doc = (await req.payload.create({
    collection: MESSAGES_SLUG as never,
    data: {
      template: template.name,
      receptor,
      tokens: template.sensitive ? redactTokens(input.tokens) : input.tokens,
      sensitive: template.sensitive,
      mode: "immediate",
      tries: 1,
      provider: await providerRef(req, input.providerId),
      providerType: input.providerType,
      ...outcome,
    } as never,
    req,
    overrideAccess: true,
    depth: 0,
  })) as unknown as { id: string | number };

  return { messageId: String(doc.id) };
}
