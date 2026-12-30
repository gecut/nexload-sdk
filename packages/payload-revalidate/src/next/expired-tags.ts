export const MAX_EXPIRED_TAGS = 1000;

/** The tags that expired. A plain set, because two copies of this package can share the one of the process. */
const PROCESS_TAGS = Symbol.for("@nexload-sdk/payload-revalidate/expired-tags");

export type ExpiredTags = {
  add(tag: string): void;
  has(tag: string): boolean;
};

/**
 * Remembers the last 1,000 tags that expired. The oldest tag leaves first.
 *
 * In Next.js a `"max"` after an expiry moves the expiry of the tag one year ahead, so an entry
 * from before the expiry would be served again. The handler expires a remembered tag once more
 * instead.
 *
 * There is no time limit. The default cache keeps an old entry until the `revalidate` time of
 * that entry, which is 30 days with `cacheLife("max")` and can be longer. A read after the expiry
 * does not replace the entry when the document is gone, because a cached function that throws
 * stores nothing. The cost is small: a tag that expired once makes the next visitor wait at each
 * later change, instead of serving the old entry once more.
 */
export function createExpiredTags(tags = new Set<string>()): ExpiredTags {
  return {
    add(tag) {
      // Deleted first, so that a tag that expires again becomes the newest entry.
      tags.delete(tag);
      tags.add(tag);

      if (tags.size > MAX_EXPIRED_TAGS) {
        const oldest = tags.values().next();

        if (!oldest.done) {
          tags.delete(oldest.value);
        }
      }
    },
    has: (tag) => tags.has(tag),
  };
}

/**
 * The memory for `next/cache.js`. The default cache is one for the process, so all handlers share
 * this memory: two routes, a handler built inside `POST`, or two bundled copies of this package.
 */
export function processExpiredTags(): ExpiredTags {
  const shared = globalThis as typeof globalThis & {
    [PROCESS_TAGS]?: Set<string>;
  };

  shared[PROCESS_TAGS] ??= new Set();

  return createExpiredTags(shared[PROCESS_TAGS]);
}
