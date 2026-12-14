import { z } from "zod";

import { defineSmsAdapterDescriptor, defineSmsTemplates, mockSmsDescriptor } from "../../dist/index.js";

/** A provider type no template maps: activating it is refused. */
export const otherDescriptor = defineSmsAdapterDescriptor({
  type: "other",
  credentials: z.object({ apiKey: z.string().min(1) }),
  mapping: z.object({ id: z.string().min(1) }),
});

export const providerTypes = [mockSmsDescriptor, otherDescriptor];

export const templates = defineSmsTemplates(providerTypes, {
  otp: { tokens: ["token"], sensitive: true, providers: { mock: { template: "otp" } } },
  timed: { tokens: ["token"], ttlMs: 120_000, providers: { mock: { template: "timed" } } },
  notice: { tokens: ["token", "token10"], optional: ["token10"], providers: { mock: { template: "notice" } } },
});
