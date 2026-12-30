export const MAX_EXPIRED_TAGS = 1000;
export const EXPIRED_TAG_MEMORY_MS = 86_400_000;

/**
 * Remembers the tags that expired in the last 24 hours, at most 1,000 of them.
 *
 * In Next.js a `"max"` after an expiry moves the expiry of the tag one year ahead, so an entry
 * that nobody read in between would be served again. The handler expires a remembered tag once
 * more instead. The default cache lives in one process, and so does this memory. The oldest tag
 * leaves first when the memory is full.
 */
export function createExpiredTags(): {
  add(tag: string): void;
  has(tag: string): boolean;
} {
  const expiredAt = new Map<string, number>();

  return {
    add(tag) {
      // Deleted first, so that a tag that expires again becomes the newest entry.
      expiredAt.delete(tag);
      expiredAt.set(tag, Date.now());

      if (expiredAt.size > MAX_EXPIRED_TAGS) {
        const oldest = expiredAt.keys().next();

        if (!oldest.done) {
          expiredAt.delete(oldest.value);
        }
      }
    },
    has(tag) {
      const at = expiredAt.get(tag);

      if (at === undefined) {
        return false;
      }

      if (Date.now() - at < EXPIRED_TAG_MEMORY_MS) {
        return true;
      }

      expiredAt.delete(tag);

      return false;
    },
  };
}
