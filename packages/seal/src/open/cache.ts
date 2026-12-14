export type TtlCache = {
  get(token: string): string | undefined;
  set(token: string, json: string): void;
  readonly size: number;
};

/**
 * In-memory map from token to its decrypted JSON text, each entry living `ttlMs`. A re-sealed value
 * is a new token, so a stale entry is never served for new credentials; it ages out. Expired entries
 * are pruned on every `get`. `ttlMs` 0 stores nothing. Plaintext lives only here and is never logged.
 */
export function createTtlCache(ttlMs: number, now: () => number = Date.now): TtlCache {
  const entries = new Map<string, { json: string; expiresAt: number }>();

  const prune = (at: number) => {
    for (const [token, entry] of entries) if (entry.expiresAt <= at) entries.delete(token);
  };

  return {
    get(token) {
      if (ttlMs === 0) return undefined;
      prune(now());

      return entries.get(token)?.json;
    },
    set(token, json) {
      if (ttlMs === 0) return;
      entries.set(token, { json, expiresAt: now() + ttlMs });
    },
    get size() {
      return entries.size;
    },
  };
}
