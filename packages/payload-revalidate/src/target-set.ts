import type { BatchMeta, WireBatch, WirePath } from "./types.js";

import { pathKey } from "./wire.js";

/** Targets of several writes. A tag or path that comes twice is kept once. */
export type TargetSet = {
  tags: Set<string>;
  /** Tags to expire at once; each is also in `tags`. */
  expire: Set<string>;
  paths: Map<string, WirePath>;
  meta: BatchMeta;
  /** Trace IDs of the writes, the first `MAX_TRACE_IDS` of them. */
  traceIds: Set<string>;
};

const MAX_TRACE_IDS = 10;
const META_KEYS = ["collection", "global", "id"] as const;

/** Keeps only the values that are equal in all of them. */
export function mergeMeta(metas: Iterable<BatchMeta>): BatchMeta {
  let merged: BatchMeta | undefined;

  for (const meta of metas) {
    if (!merged) {
      merged = { ...meta };

      continue;
    }

    for (const key of META_KEYS) {
      if (merged[key] !== meta[key]) {
        delete merged[key];
      }
    }
  }

  return merged ?? {};
}

/** Gives the first `MAX_TRACE_IDS` different IDs. */
export function mergeTraceIds(lists: Iterable<Iterable<string>>): Set<string> {
  const merged = new Set<string>();

  for (const list of lists) {
    for (const traceId of list) {
      if (merged.size >= MAX_TRACE_IDS) {
        return merged;
      }

      merged.add(traceId);
    }
  }

  return merged;
}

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
export function createTargetSet(
  batch: WireBatch,
  meta: BatchMeta,
  traceId?: string,
): TargetSet {
  const set: TargetSet = {
    tags: new Set(),
    expire: new Set(),
    paths: new Map(),
    meta: Object.fromEntries(
      Object.entries<string | number | undefined>(meta).filter(([, value]) => value !== undefined),
    ),
    traceIds: new Set(traceId ? [traceId] : []),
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
  traceId?: string,
): void {
  addBatch(into, batch);
  into.meta = mergeMeta([into.meta, meta]);

  if (traceId) {
    into.traceIds = mergeTraceIds([into.traceIds, [traceId]]);
  }
}
