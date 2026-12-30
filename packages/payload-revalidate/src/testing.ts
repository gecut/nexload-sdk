import type { Revalidator, RevalidatorOptions, WireBatch } from "./types.js";

import { createRevalidatorWith } from "./revalidator.js";

/**
 * Creates an in-memory test revalidator that records dispatched batches.
 */
export function createTestRevalidator(options?: Partial<RevalidatorOptions>): {
  revalidator: Revalidator;
  calls: WireBatch[];
  clear(): void;
} {
  const calls: WireBatch[] = [];
  const revalidator = createRevalidatorWith(
    { url: "http://test.invalid", ...options },
    async (batch: WireBatch) => {
      calls.push(batch);

      return { status: "sent" };
    },
  );

  return {
    revalidator,
    calls,
    clear(): void {
      calls.length = 0;
    },
  };
}
