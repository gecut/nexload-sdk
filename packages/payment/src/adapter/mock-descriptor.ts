import { z } from "zod";

import { defineAdapterDescriptor } from "./define.js";

export const mockDescriptor = defineAdapterDescriptor({
  type: "mock",
  unit: "IRR",
  credentials: z.object({ merchant: z.string().min(1) }),
  capabilities: { inquiry: true, refund: true },
  timing: { verifyDeadlineMs: 600_000, reconcileAfterMs: 60_000 },
  requiresItems: false,
  testCredentials: (c) => c.merchant === "test",
});
