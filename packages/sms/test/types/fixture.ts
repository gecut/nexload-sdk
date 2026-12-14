import { z } from "zod";

import { defineSmsAdapterDescriptor, defineSmsTemplates, mockSmsDescriptor } from "../../src/index.js";

const other = defineSmsAdapterDescriptor({ type: "other", credentials: z.object({ k: z.string() }), mapping: z.object({ id: z.number() }) });

export const templates = defineSmsTemplates([mockSmsDescriptor, other], {
  otp: { tokens: ["token"], sensitive: true, providers: { mock: { template: "otp" }, other: { id: 1 } } },
  notice: { tokens: ["token", "token10"], optional: ["token10"], providers: { mock: { template: "notice" } } },
});
