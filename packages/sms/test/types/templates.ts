import { defineSmsTemplates, mockSmsDescriptor, type SmsMessageInput } from "../../src/index.js";

import type { enqueueSms, EnqueueSmsOptions, EnqueueSmsResult } from "../../src/payload/index.js";

import type { templates } from "./fixture.js";

type Input = SmsMessageInput<typeof templates>;

export const ok: Input[] = [
  { template: "otp", to: "09121234567", tokens: { token: "1234" } },
  { template: "notice", to: "x", tokens: { token: "a" } },
  { template: "notice", to: "x", tokens: { token: "a", token10: "b c" } },
];
// @ts-expect-error a required token is missing
export const missing: Input = { template: "otp", to: "x", tokens: {} };
// @ts-expect-error an unknown token
export const unknownToken: Input = { template: "otp", to: "x", tokens: { token: "1", extra: "2" } };
// @ts-expect-error an unknown template
export const unknownTemplate: Input = { template: "nope", to: "x", tokens: { token: "1" } };
// @ts-expect-error a mapping for a provider type that was not given
defineSmsTemplates([mockSmsDescriptor], { a: { tokens: ["token"], providers: { kavenegar: { pattern: "a" } } } });
// @ts-expect-error a mapping of the wrong shape
defineSmsTemplates([mockSmsDescriptor], { a: { tokens: ["token"], providers: { mock: { pattern: "a" } } } });
/** Without a registered templates module, the input is loose. */
export const loose: SmsMessageInput = { template: "anything", to: "x", tokens: { any: "value" } };

export const keyed: Parameters<typeof enqueueSms>[2] = { idempotencyKey: "order-1" };
export const withoutKey: EnqueueSmsOptions = {};
// @ts-expect-error a key is a string
export const numericKey: EnqueueSmsOptions = { idempotencyKey: 1 };

/** A duplicate names the message that has the key; an invalid receptor has none. */
export function messageIdOf(result: EnqueueSmsResult): string | null {
  if (result.queued) return result.id;

  switch (result.reason) {
    case "duplicate":
      return result.id;
    case "invalid-receptor":
      // @ts-expect-error nothing was queued
      return result.id ?? null;
  }
}
