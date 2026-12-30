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

/** The longest delay a timer takes; a longer one would fire at once. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * In-memory map from token to its decrypted JSON text, each entry living `ttlMs` and at most
 * `maxEntries` kept (oldest evicted first). A re-sealed value is a new token, so a stale entry is
 * never served for new credentials; it ages out. `get` drops only the entry it reads when expired;
 * `set` prunes every expired entry, and one timer removes an entry at its end when nobody calls. The
 * timer never keeps the process alive and exists only while there are entries. `ttlMs` 0 stores
 * nothing. Plaintext lives only here and is never logged.
 */
export function createTtlCache(ttlMs: number, now: () => number = Date.now, options: TtlCacheOptions = {}): TtlCache {
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const entries = new Map<string, { json: string; expiresAt: number }>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const prune = (at: number) => {
    for (const [token, entry] of entries) if (entry.expiresAt <= at) entries.delete(token);
  };

  // One timer, for the first entry: every entry lives equally long, so the entries stand in order of their end.
  const schedule = () => {
    const first = entries.values().next().value;

    if (!first) {
      clearTimeout(timer);
      timer = undefined;

      return;
    }
    if (timer !== undefined) return;

    timer = setTimeout(() => {
      timer = undefined;
      prune(now());
      schedule();
    }, Math.min(Math.max(first.expiresAt - now(), 1), MAX_TIMER_MS));
    // A browser returns a number, which has no `unref`.
    (timer as { unref?: () => void }).unref?.();
  };

  return {
    get(token) {
      if (ttlMs === 0) return undefined;

      const entry = entries.get(token);

      if (!entry) return undefined;
      if (entry.expiresAt <= now()) {
        entries.delete(token);
        schedule();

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
      schedule();
    },
    get size() {
      return entries.size;
    },
  };
}
