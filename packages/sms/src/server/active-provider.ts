import type { DeliveryProvider, SmsRuntime } from "./runtime.js";

/**
 * Reads the active provider and reuses it for `cacheMs`. Calls that come during a read share it, so CMS gets one request
 * when the time is over, not one for each send. A failed read rejects for everyone who waits for it and is not kept.
 */
export function createActiveProvider(runtime: Pick<SmsRuntime, "callCms" | "cms">, cacheMs: number): () => Promise<DeliveryProvider> {
  let cached: { provider: DeliveryProvider; until: number } | undefined;
  let reading: Promise<DeliveryProvider> | undefined;

  async function read(): Promise<DeliveryProvider> {
    try {
      const provider = await runtime.callCms((signal) => runtime.cms.getActiveProvider({}, { signal }));

      cached = { provider, until: performance.now() + cacheMs };

      return provider;
    } finally {
      reading = undefined;
    }
  }

  return async () => {
    if (cached && performance.now() < cached.until) return cached.provider;

    reading ??= read();

    return reading;
  };
}
