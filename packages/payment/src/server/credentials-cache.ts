import { openCredentials } from "../seal/open.js";

export type SealPrivateKey = { keyId: string; privateKey: string };

export type CredentialsCache = {
  /** Opens a sealed blob, or returns the plaintext opened from the same blob within the TTL. */
  open(blob: string): unknown;
};

/**
 * Keeps opened credentials in memory for `ttlMs`, keyed by the sealed blob (spec section 8). A
 * re-sealed method gets a new blob, so a stale entry is never served for new credentials; it ages
 * out. Plaintext lives only in this map and is never logged.
 */
export function createCredentialsCache(keys: readonly SealPrivateKey[], ttlMs: number): CredentialsCache {
  const entries = new Map<string, { value: unknown; expiresAt: number }>();
  const keyList = [...keys];

  const prune = (now: number) => {
    for (const [blob, entry] of entries) if (entry.expiresAt <= now) entries.delete(blob);
  };

  return {
    open(blob) {
      const now = Date.now();
      const cached = entries.get(blob);

      if (cached && cached.expiresAt > now) return cached.value;

      prune(now);

      const value = openCredentials(blob, keyList);

      if (ttlMs > 0) entries.set(blob, { value, expiresAt: now + ttlMs });

      return value;
    },
  };
}
