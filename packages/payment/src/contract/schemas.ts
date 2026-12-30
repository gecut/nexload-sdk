import { z } from "zod";

export const MoneySchema = z.object({
  amount: z.number().int().nonnegative(),
  unit: z.enum(["IRR", "IRT"]),
});

/** An amount that can be below zero. Only a method adjustment uses it: a discount is negative. */
export const SignedMoneySchema = z.object({
  amount: z.number().int(),
  unit: z.enum(["IRR", "IRT"]),
});

export const RedirectSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("GET"), url: z.string() }),
  z.object({ method: z.literal("POST"), url: z.string(), fields: z.record(z.string(), z.string()) }),
]);

export const InvoiceItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  quantity: z.number(),
  unitPrice: MoneySchema,
});

export const CustomerSchema = z.object({
  mobile: z.string(),
  nationalCode: z.string().optional(),
});

export const AttemptStatusSchema = z.enum([
  "created",
  "redirected",
  "verifying",
  "paid",
  "failed",
  "cancelled",
  "expired",
  "awaiting-review",
  "rejected",
]);

export const InvoiceStatusSchema = z.enum([
  "open",
  "awaiting-review",
  "paid",
  "partially-refunded",
  "refunded",
  "cancelled",
]);

export const VerifyStatusSchema = z.enum(["paid", "already-verified", "pending", "failed", "cancelled", "retryable"]);

export const ModeSchema = z.enum(["sandbox", "live"]);

export const SealedCredentialsSchema = z.string().nullable();

export const ProviderRefSchema = z.record(z.string(), z.unknown());

export const TaskKindSchema = z.enum(["deliver", "cancel", "update"]);

export const VerifyReportSchema = z.object({
  status: VerifyStatusSchema,
  verifiedAmount: MoneySchema.optional(),
  refNumber: z.string().optional(),
  cardMasked: z.string().optional(),
  failureCode: z.string().optional(),
  providerData: z.unknown().optional(),
  providerRef: ProviderRefSchema.optional(),
});
