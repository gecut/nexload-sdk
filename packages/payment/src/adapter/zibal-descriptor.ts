import { z } from "zod";

import { defineAdapterDescriptor } from "./define.js";

/** Zibal documents this merchant for tests. It never moves money. */
const TEST_MERCHANT = "zibal";

/**
 * Zibal's card gateway. Zibal documents no time limit for the verify, so `verifyDeadlineMs` is a choice: how long the
 * engine waits for a customer who never comes back.
 */
export const zibalDescriptor = defineAdapterDescriptor({
  type: "zibal",
  unit: "IRR",
  credentials: z.object({ merchant: z.string().min(1).describe("Zibal merchant code") }),
  capabilities: { inquiry: true, testConnection: true },
  timing: { verifyDeadlineMs: 30 * 60_000, reconcileAfterMs: 2 * 60_000 },
  requiresItems: false,
  testCredentials: (credentials) => credentials.merchant === TEST_MERCHANT,
});
