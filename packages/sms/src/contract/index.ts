import * as z from "zod";

import { defineCMSOperations, operation } from "@nexload-sdk/payload-operations/contract";

import type { SmsErrorCode } from "../core/errors.js";

import { ClaimedMessageSchema, ImmediateResultSchema, MessageStatusSchema, ProviderSchema, ReportResultSchema, TokensSchema } from "./schemas.js";

export * from "./schemas.js";

type ErrorDefinition = { message: string; status: number };

const errorDefinitions: Record<SmsErrorCode, ErrorDefinition> = {
  INVALID_CREDENTIALS: { message: "SMS provider credentials are invalid.", status: 422 },
  SEAL_INVALID: { message: "Sealed credentials are invalid.", status: 422 },
  SEAL_KEY_UNKNOWN: { message: "Seal key is unknown.", status: 422 },
  NO_ACTIVE_PROVIDER: { message: "No SMS provider is active.", status: 409 },
  PROVIDER_UNMAPPED: { message: "A template has no mapping for this provider type.", status: 409 },
  PROVIDER_ERROR: { message: "SMS provider returned an error.", status: 502 },
  PROVIDER_TIMEOUT: { message: "SMS provider did not answer in time.", status: 504 },
  INVALID_RECEPTOR: { message: "Receptor is not a valid mobile number.", status: 422 },
  INVALID_TOKENS: { message: "Template tokens are missing or unknown.", status: 422 },
  TEMPLATE_UNKNOWN: { message: "SMS template is unknown.", status: 422 },
  MESSAGE_NOT_FOUND: { message: "SMS message not found.", status: 404 },
  INVALID_TRANSITION: { message: "Status transition is not allowed.", status: 409 },
  PROVIDER_ACCOUNT: { message: "SMS provider account has a problem (credit, key or username).", status: 502 },
  TEMPLATE_NOT_DEPLOYED: { message: "The API does not know this SMS template yet (deploy order).", status: 409 },
  EXPIRED: { message: "SMS message expired before it could be sent.", status: 409 },
  CLAIM_LIMIT: { message: "SMS message was claimed too many times without a report.", status: 409 },
};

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
