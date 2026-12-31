import { z } from "zod";

import { defineAdapterDescriptor } from "./define.js";

/**
 * SnappPay's online credit purchase. The merchant portal gives the base URL of production and of stage; public sources
 * disagree about both, so it is a part of the credentials. SnappPay documents no time limit for the verify, so
 * `verifyDeadlineMs` is a choice, as in Zibal's descriptor.
 */
export const snapppayDescriptor = defineAdapterDescriptor({
  type: "snapppay",
  unit: "IRR",
  credentials: z.object({
    // A pattern and not `z.url()`: the admin panel checks the JSON Schema of this object, which would lose the protocol.
    baseUrl: z
      .string()
      .regex(/^https:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?$/)
      .describe("Base URL from the merchant portal"),
    clientId: z.string().min(1),
    clientSecret: z.string().min(1),
    username: z.string().min(1),
    password: z.string().min(1),
  }),
  capabilities: { inquiry: true, eligibility: true, cancel: true, update: true, testConnection: true },
  timing: { verifyDeadlineMs: 30 * 60_000, reconcileAfterMs: 2 * 60_000 },
  requiresItems: true,
  forbidsSurcharge: true,
});
