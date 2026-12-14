import { z } from "zod";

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
  tries: z.number().int().nonnegative(),
  /** The lease this claim holds; `reportMessage` must send it back. */
  claimedAt: z.iso.datetime(),
});

const failureCode = z.string().min(1).max(100);
const sent = z.object({ outcome: z.literal("sent"), providerMessageId: z.string().max(200).optional(), providerData: z.unknown().optional() });
const failed = z.object({ outcome: z.literal("failed"), code: failureCode });

export const ReportResultSchema = z.discriminatedUnion("outcome", [sent, failed, z.object({ outcome: z.literal("retry"), code: failureCode })]);

export const ImmediateResultSchema = z.discriminatedUnion("outcome", [sent, failed]);
