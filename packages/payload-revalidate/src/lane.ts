import { AsyncLocalStorage } from "node:async_hooks";

import { type Logger, withLogContext } from "@nexload-sdk/logger";

import type {
  BatchMeta,
  RequestMeta,
  SendOutcome,
  Transport,
  WireBatch,
  WirePath,
} from "./types.js";

import { backoffMs } from "./sender.js";
import { mergeMeta, mergeTraceIds, type TargetSet } from "./target-set.js";
import { chunkBatch, pathKey } from "./wire.js";

/** How many targets can wait for their turn. The targets of the round under way come on top. */
export const MAX_WAITING_TARGETS = 50_000;

export interface Lane {
  /** Adds the targets of one committed change. The first ones leave in the same turn. */
  push(set: TargetSet): void;
  /** Resolves when nothing waits and no request is open. */
  idle(): Promise<void>;
  /**
   * From now on a pause between two attempts does not keep the process alive. The attempts go on for as long as something
   * else does. `hold()` takes this back.
   */
  letGo(): void;
  /** A new change was made. A pause between two attempts keeps the process alive again. */
  hold(): void;
  readonly isIdle: boolean;
  /** The number of targets that were not delivered so far. */
  readonly givenUp: number;
}

type Target = {
  value: string | WirePath;
  expires: boolean;
  meta: BatchMeta;
  traceIds: Set<string>;
  /** The time of the last change that asked for it. */
  since: number;
  /** Requests that had this target since then. */
  attempts: number;
  /** The value of `requestCount` at that time. */
  requestsBefore: number;
};

type Chunk = { batch: WireBatch; targets: Array<[string, Target]> };

const tagKey = (tag: string): string => `t|${tag}`;
const pathTargetKey = (path: WirePath): string => `p|${pathKey(path)}`;

function toBatch(targets: Iterable<Target>): WireBatch {
  const tags: string[] = [];
  const paths: WirePath[] = [];
  const expire: string[] = [];

  for (const { value, expires } of targets) {
    if (typeof value !== "string") {
      paths.push(value);

      continue;
    }

    tags.push(value);

    if (expires) {
      expire.push(value);
    }
  }

  return { tags, paths, ...(expire.length > 0 && { expire }) };
}

/** The most attempts of a target in the chunk. */
function chunkAttempts({ targets }: Chunk): number {
  return targets.reduce((most, [, { attempts }]) => Math.max(most, attempts), 0);
}

/** Splits the targets into requests. The ones that have failed most often come last. */
function toChunks(targets: Map<string, Target>): Chunk[] {
  const pick = (key: string): [string, Target] => [
    key,
    targets.get(key) as Target,
  ];

  return chunkBatch(toBatch(targets.values()))
    .map((batch) => ({
      batch,
      targets: [
        ...batch.tags.map((tag) => pick(tagKey(tag))),
        ...batch.paths.map((path) => pick(pathTargetKey(path))),
      ],
    }))
    .sort((a, b) => chunkAttempts(a) - chunkAttempts(b));
}

/** Adds what an earlier change asked for to a target that a later change asked for too. */
function absorb(later: Target, earlier: Target): void {
  later.expires ||= earlier.expires;
  later.meta = mergeMeta([earlier.meta, later.meta]);
  later.traceIds = mergeTraceIds([earlier.traceIds, later.traceIds]);
}

/** Gives the values for the log entries about several targets. */
function describe(targets: Target[]): {
  meta: RequestMeta;
  counts: { tagCount: number; pathCount: number };
  traceId: string | undefined;
} {
  const traceIds = [
    ...mergeTraceIds(new Set(targets.map((target) => target.traceIds))),
  ];
  const tagCount = targets.filter(
    ({ value }) => typeof value === "string",
  ).length;

  return {
    meta: {
      ...mergeMeta(new Set(targets.map(({ meta }) => meta))),
      ...(traceIds.length > 1 && { traceIds }),
    },
    counts: { tagCount, pathCount: targets.length - tagCount },
    traceId: traceIds[0],
  };
}

/** Runs a function with a trace ID in its log context, when there is one. */
function withTrace<T>(traceId: string | undefined, fn: () => T): T {
  return traceId === undefined ? fn() : withLogContext({ traceId }, fn);
}

/**
 * Creates the way out of one revalidator. It sends one request at a time and merges the changes that arrive meanwhile,
 * so a target that many of them name is sent once.
 *
 * After a temporary error it waits, 5 s at most, and sends the other targets first. A target is given up when it is
 * `retryForMs` old and had more than `retries` attempts. In an outage there is no time to try each target of a large
 * change that often, so it is also given up when the web app has not answered for `retryForMs` since the target came,
 * and more than `retries` requests failed in that time. With `retryForMs: 0` only the number of attempts counts.
 */
export function createLane(options: {
  transport: Transport;
  logger: Logger;
  retries: number;
  retryForMs: number;
  maxWaiting?: number;
}): Lane {
  const {
    transport,
    logger,
    retries,
    retryForMs,
    maxWaiting = MAX_WAITING_TARGETS,
  } = options;
  // The requests of a merged batch belong to no single save, so they run in the context that made the lane.
  const outside = AsyncLocalStorage.snapshot();
  let waiting = new Map<string, Target>();
  let isRunning = false;
  let loop = Promise.resolve();
  let givenUp = 0;
  let requestCount = 0;
  /** The value of `requestCount` at the last answer that was not a temporary error. */
  let answeredCount = 0;
  /** The time of the first temporary error since that answer. */
  let downSince: number | undefined;
  /** The timer of the pause that runs. */
  let pauseTimer: ReturnType<typeof setTimeout> | undefined;
  let isLetGo = false;

  async function pause(ms: number): Promise<void> {
    await new Promise<void>((resolve) => {
      pauseTimer = setTimeout(resolve, ms);

      if (isLetGo) {
        pauseTimer.unref();
      }
    });
    pauseTimer = undefined;
  }

  function isSpent({ since, attempts, requestsBefore }: Target): boolean {
    const now = Date.now();

    if (attempts > retries) {
      return now - since >= retryForMs;
    }

    return (
      retryForMs > 0 &&
      downSince !== undefined &&
      now - Math.max(since, downSince) >= retryForMs &&
      requestCount - Math.max(answeredCount, requestsBefore) > retries
    );
  }

  function markAnswered(): void {
    answeredCount = requestCount;
    downSince = undefined;
  }

  /** Drops the oldest targets above the bound. */
  function trim(): void {
    const excess = waiting.size - maxWaiting;

    if (excess <= 0) {
      return;
    }

    const dropped = [...waiting].slice(0, excess);

    for (const [key] of dropped) {
      waiting.delete(key);
    }

    givenUp += dropped.length;

    const { meta, counts, traceId } = describe(dropped.map(([, target]) => target));

    withTrace(traceId, () => {
      logger.warn(
        {
          event: "revalidate.batch.dropped",
          ...meta,
          ...counts,
          reason: "queue_full",
          outcome: "dropped",
        },
        "revalidate.batch.dropped",
      );
    });
  }

  async function sendChunk({ batch, targets }: Chunk): Promise<SendOutcome> {
    let attempt = 0;

    requestCount += 1;

    for (const [, target] of targets) {
      target.attempts += 1;
      attempt = Math.max(attempt, target.attempts);
    }

    const { meta, traceId } = describe(targets.map(([, target]) => target));

    try {
      return await withTrace(traceId, () =>
        transport(batch, meta, {
          attempt,
          canRetry: () =>
            targets.some(([key, target]) => waiting.has(key) || !isSpent(target)),
        }),
      );
    } catch (error) {
      return { status: "failed", error };
    }
  }

  /**
   * Merges the targets of a chunk that came again meanwhile into the ones that wait, which keep their new place and
   * time. Gives the other targets.
   */
  function mergeIntoWaiting({ targets }: Chunk): Array<[string, Target]> {
    return targets.filter(([key, target]) => {
      const later = waiting.get(key);

      if (later) {
        absorb(later, target);
      }

      return !later;
    });
  }

  /** Puts back what a round did not deliver, and gives the targets that have no time left. */
  function putBack(tried: Chunk, unsent: Chunk[]): Target[] {
    const first = unsent.flatMap(mergeIntoWaiting);
    const last = mergeIntoWaiting(tried);

    waiting = new Map([...first, ...waiting, ...last]);

    const spent = [...waiting].filter(([, target]) => isSpent(target));

    for (const [key] of spent) {
      waiting.delete(key);
    }

    return spent.map(([, target]) => target);
  }

  function logFlushed(targets: Target[], failure?: { error: unknown }): void {
    if (targets.length === 0) {
      return;
    }

    const { meta, counts, traceId } = describe(targets);
    const event = "revalidate.batch.flushed";

    withTrace(traceId, () => {
      if (failure) {
        logger.error(
          { event, ...meta, ...counts, outcome: "failed", err: failure.error },
          event,
        );
      } else {
        logger.info({ event, ...meta, ...counts, outcome: "ok" }, event);
      }
    });
  }

  /**
   * Sends all that waits, up to the first temporary error. Gives the time to wait before the next round, in
   * milliseconds.
   */
  async function runRound(): Promise<number> {
    const chunks = toChunks(waiting);
    const delivered: Target[] = [];
    // Can grow by more targets than a call can have arguments, so `push(...)` is only for those of one chunk.
    let lost: Target[] = [];
    let failure: { error: unknown } | undefined;
    let pauseMs = 0;

    waiting = new Map();

    for (const [index, chunk] of chunks.entries()) {
      const outcome = await sendChunk(chunk);

      if (outcome.status === "retry") {
        downSince ??= Date.now();

        const spent = putBack(chunk, chunks.slice(index + 1));

        lost = [...lost, ...spent];

        if (spent.length > 0) {
          failure ??= outcome;
        }

        // Without a time to wait for the web app, the pauses are the ones of `send()`.
        pauseMs = backoffMs(
          retryForMs > 0 ? requestCount - answeredCount : chunkAttempts(chunk),
        );
        break;
      }

      markAnswered();

      if (outcome.status === "sent") {
        delivered.push(...chunk.targets.map(([, target]) => target));
      } else {
        lost.push(...mergeIntoWaiting(chunk).map(([, target]) => target));
        failure ??= outcome;
      }
    }

    givenUp += lost.length;
    logFlushed(delivered);
    logFlushed(lost, failure);
    trim();

    return pauseMs;
  }

  async function run(): Promise<void> {
    markAnswered();

    try {
      while (waiting.size > 0) {
        const pauseMs = await runRound();

        if (pauseMs > 0 && waiting.size > 0) {
          await pause(pauseMs);
        }
      }
    } finally {
      // Also after an unexpected error, so that the next change starts the lane again.
      isRunning = false;
    }
  }

  return {
    push(set: TargetSet): void {
      const { expire, meta, paths, tags, traceIds } = set;
      const since = Date.now();

      const add = (key: string, value: string | WirePath): void => {
        const target: Target = {
          value,
          expires: typeof value === "string" && expire.has(value),
          meta,
          traceIds,
          since,
          attempts: 0,
          requestsBefore: requestCount,
        };
        const earlier = waiting.get(key);

        if (earlier) {
          absorb(target, earlier);
          // So that it moves to the end.
          waiting.delete(key);
        }

        waiting.set(key, target);
      };

      for (const tag of tags) {
        add(tagKey(tag), tag);
      }

      for (const path of paths.values()) {
        add(pathTargetKey(path), path);
      }

      if (!isRunning && waiting.size > 0) {
        isRunning = true;
        // Takes all that waits at once, so the bound does not cut a single large change.
        loop = outside(run);
        // Only `idle()` reports an unexpected error. Without a waiter it must not end the process.
        loop.catch(() => {});
      }

      outside(trim);
    },

    async idle(): Promise<void> {
      while (isRunning) {
        await loop;
      }
    },

    letGo(): void {
      isLetGo = true;
      pauseTimer?.unref();
    },

    hold(): void {
      isLetGo = false;
      pauseTimer?.ref();
    },

    get isIdle(): boolean {
      return !isRunning;
    },

    get givenUp(): number {
      return givenUp;
    },
  };
}
