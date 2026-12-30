import * as z from "zod";

export const MessageStatusSchema = z.enum(["queued", "claimed", "sent", "failed"]);

export const TokensSchema = z.record(z.string(), z.string());

/** The active provider as API needs it. `sealedCredentials` is the JWE token, never opened by CMS. */
export const ProviderSchema = z.object({
  providerId: z.string(),
  providerType: z.string(),
  sender: z.string().optional(),
  sealedCredentials: z.string().nullable(),
});

export const ClaimedMessageSchema = z.object({
  messageId: z.string(),
  template: z.string(),
  receptor: z.string(),
  tokens: TokensSchema,
  /** The lease this claim holds; `reportMessage` must send it back. */
  claimedAt: z.iso.datetime(),
  /**
   * How long the message is worth sending, in milliseconds from the claim call. Missing when it does not expire, or when CMS is
   * older than this field. A duration, not a time, so the clocks of CMS and API may differ.
   */
  expiresInMs: z.number().int().positive().optional(),
});

const failureCode = z.string().min(1).max(100);
const sent = z.object({ outcome: z.literal("sent"), providerMessageId: z.string().max(200).optional(), providerData: z.unknown().optional() });
const failed = z.object({ outcome: z.literal("failed"), code: failureCode });

const retry = z.object({ outcome: z.literal("retry"), code: failureCode });
/** The worker did not try to send the message: it is queued again at once and spends no try. A CMS older than this outcome refuses it. */
const released = z.object({ outcome: z.literal("released") });

export const ReportResultSchema = z.discriminatedUnion("outcome", [sent, failed, retry, released]);

export const ImmediateResultSchema = z.discriminatedUnion("outcome", [sent, failed]);
