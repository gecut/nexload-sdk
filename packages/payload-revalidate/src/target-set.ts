import type { BatchMeta, WireBatch, WirePath } from "./types.js";

import { pathKey } from "./wire.js";

/** Targets of several writes. A tag or path that comes twice is kept once. */
export type TargetSet = {
  tags: Set<string>;
  /** Tags to expire at once; each is also in `tags`. */
  expire: Set<string>;
  paths: Map<string, WirePath>;
  meta: BatchMeta;
};

const META_KEYS = ["collection", "global", "id"] as const;

function addBatch(into: TargetSet, batch: WireBatch): void {
  for (const tag of batch.tags) {
    into.tags.add(tag);
  }

  for (const tag of batch.expire ?? []) {
    into.expire.add(tag);
  }

  for (const path of batch.paths) {
    const key = pathKey(path);

    if (!into.paths.has(key)) {
      into.paths.set(key, path);
    }
  }
}

/**
 * Creates a set that holds the targets of one write.
 */
export function createTargetSet(batch: WireBatch, meta: BatchMeta): TargetSet {
  const set: TargetSet = {
    tags: new Set(),
    expire: new Set(),
    paths: new Map(),
    meta: Object.fromEntries(
      Object.entries<string | number | undefined>(meta).filter(([, value]) => value !== undefined),
    ),
  };

  addBatch(set, batch);

  return set;
}

/**
 * Adds the targets of one more write. A tag that expires in one of the writes expires, and `meta`
 * keeps only the values that are equal in all of them.
 */
export function mergeTargets(
  into: TargetSet,
  batch: WireBatch,
  meta: BatchMeta,
): void {
  addBatch(into, batch);

  for (const key of META_KEYS) {
    if (into.meta[key] !== meta[key]) {
      delete into.meta[key];
    }
  }
}

/**
 * Gives the set as one batch, which can be larger than one request.
 */
export function toWireBatch(set: TargetSet): WireBatch {
  return {
    tags: [...set.tags],
    paths: [...set.paths.values()],
    ...(set.expire.size > 0 && { expire: [...set.expire] }),
  };
}
