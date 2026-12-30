import * as z from "zod";

import { defineCMSOperations, operation } from "@nexload-sdk/payload-operations/contract";

import type { SmsErrorCode } from "../core/errors.js";

import { type ErrorDefinition, errorDefinitions } from "./errors.js";
import { ClaimedMessageSchema, ImmediateResultSchema, MessageStatusSchema, ProviderSchema, ReportResultSchema, TokensSchema } from "./schemas.js";

export * from "./schemas.js";

function errorsFor<const K extends SmsErrorCode>(...codes: K[]): { [P in K]: ErrorDefinition } {
  const out = {} as { [P in K]: ErrorDefinition };

  for (const code of codes) out[code] = errorDefinitions[code];

  return out;
}

export const smsContract = defineCMSOperations({
  sms: {
    claimMessages: operation({
      input: z.object({ limit: z.number().int().min(1).max(50), leaseMs: z.number().int().positive() }),
      output: z.object({ provider: ProviderSchema.nullable(), messages: z.array(ClaimedMessageSchema) }),
    }),
    reportMessage: operation({
      input: z.object({ messageId: z.string(), claimedAt: z.iso.datetime(), providerId: z.string(), providerType: z.string(), result: ReportResultSchema }),
      output: z.object({ status: MessageStatusSchema }),
      errors: errorsFor("MESSAGE_NOT_FOUND"),
    }),
    getActiveProvider: operation({
      input: z.object({}),
      output: ProviderSchema,
      errors: errorsFor("NO_ACTIVE_PROVIDER"),
    }),
    recordImmediate: operation({
      input: z.object({ template: z.string(), receptor: z.string(), tokens: TokensSchema, providerId: z.string(), providerType: z.string(), result: ImmediateResultSchema }),
      output: z.object({ messageId: z.string() }),
      errors: errorsFor("TEMPLATE_UNKNOWN", "INVALID_RECEPTOR"),
    }),
  },
});
