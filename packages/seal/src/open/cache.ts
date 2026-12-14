export type TtlCache = {
  get(token: string): string | undefined;
  set(token: string, json: string): void;
  readonly size: number;
};

export type TtlCacheOptions = {
  /** Most entries kept; the oldest is evicted first. Default 256. */
  maxEntries?: number;
};

const DEFAULT_MAX_ENTRIES = 256;

/**
 * In-memory map from token to its decrypted JSON text, each entry living `ttlMs` and at most
 * `maxEntries` kept (oldest evicted first). A re-sealed value is a new token, so a stale entry is
 * never served for new credentials; it ages out. `get` drops only the entry it reads when expired;
 * `set` prunes every expired entry. `ttlMs` 0 stores nothing. Plaintext lives only here and is never logged.
 */
export function createTtlCache(ttlMs: number, now: () => number = Date.now, options: TtlCacheOptions = {}): TtlCache {
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const entries = new Map<string, { json: string; expiresAt: number }>();

  const prune = (at: number) => {
    for (const [token, entry] of entries) if (entry.expiresAt <= at) entries.delete(token);
  };

  return {
    get(token) {
      if (ttlMs === 0) return undefined;

      const entry = entries.get(token);

      if (!entry) return undefined;
      if (entry.expiresAt <= now()) {
        entries.delete(token);

        return undefined;
      }

      return entry.json;
    },
    set(token, json) {
      if (ttlMs === 0 || maxEntries <= 0) return;

      const at = now();

      prune(at);
      // Re-inserting moves the token to the newest position.
      entries.delete(token);
      entries.set(token, { json, expiresAt: at + ttlMs });

      // Map iterates in insertion order, so the first key is the oldest.
      while (entries.size > maxEntries) entries.delete(entries.keys().next().value as string);
    },
    get size() {
      return entries.size;
    },
  };
}
