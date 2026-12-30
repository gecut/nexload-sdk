import type { PayloadRequest } from "payload";

import { getLogContext, type Logger } from "@nexload-sdk/logger";
import {
  isAfterCommitInstalled,
  runAfterCommit,
  transactionValue,
} from "@nexload-sdk/payload-hooks";

import type { Lane } from "./lane.js";
import type { BatchMeta, WireBatch } from "./types.js";

import { sleep } from "./sender.js";
import {
  createTargetSet,
  mergeTargets,
  type TargetSet,
} from "./target-set.js";

type BatchEntry = {
  req: PayloadRequest;
  transactionId: unknown;
  resolvedTransactionId: unknown;
  targets: TargetSet;
  waiter: Promise<void>;
};

function isSameTransaction(entry: BatchEntry, currentTxId: unknown): boolean {
  if (!entry.transactionId && !currentTxId) {
    return true;
  }

  if (currentTxId === entry.transactionId) {
    return true;
  }

  return (
    Boolean(entry.resolvedTransactionId) &&
    currentTxId === entry.resolvedTransactionId
  );
}

const POLL_INTERVAL_MS = 10;

/** The trace ID of the write that is running now. */
function currentTraceId(): string | undefined {
  const { traceId } = getLogContext();

  return typeof traceId === "string" && traceId ? traceId : undefined;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    "then" in value &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

export type Batcher = {
  add(req: PayloadRequest, batch: WireBatch, meta: BatchMeta): void;
  /** Resolves when no batch waits for its request without `afterCommitPlugin()`. */
  idle(): Promise<void>;
  readonly isIdle: boolean;
  /** The number of batches that were dropped so far, because their transaction stayed open. */
  readonly dropped: number;
};

/**
 * Creates a batcher that collects targets while a transaction is open and gives them to the lane after it has ended.
 * That does not wait for a request, so neither does the commit.
 *
 * With `afterCommitPlugin()` there is one batch per transaction, sent after its commit and never after a rollback.
 * Without it, or without a transaction, there is one batch per request object, sent when Payload clears the
 * `transactionID` of that object, and dropped when that takes longer than `waitCapMs`.
 */
export function createBatcher(options: {
  lane: Lane;
  logger: Logger;
  waitCapMs: number;
}): Batcher {
  const { lane, logger, waitCapMs } = options;
  // A symbol, so two batchers never share a batch, also when they come from two copies of this package.
  const BATCH = Symbol("@nexload-sdk/payload-revalidate/batch");
  const entriesByReq = new WeakMap<PayloadRequest, BatchEntry>();
  const pendingEntries = new Set<BatchEntry>();
  let dropped = 0;

  function forgetEntry(entry: BatchEntry): void {
    if (entriesByReq.get(entry.req) === entry) {
      entriesByReq.delete(entry.req);
    }

    pendingEntries.delete(entry);
  }

  function sendEntry(entry: BatchEntry): void {
    forgetEntry(entry);
    lane.push(entry.targets);
  }

  function dropEntry(entry: BatchEntry): void {
    forgetEntry(entry);
    dropped += 1;
    logger.warn(
      {
        event: "revalidate.batch.dropped",
        ...entry.targets.meta,
        tagCount: entry.targets.tags.size,
        pathCount: entry.targets.paths.size,
        reason: "transaction_open",
        outcome: "dropped",
      },
      "revalidate.batch.dropped",
    );
  }

  async function waitForTransactionAndFlush(entry: BatchEntry): Promise<void> {
    const t0 = entry.req.transactionID;

    if (!t0) {
      await new Promise<void>((resolve) => {
        queueMicrotask(resolve);
      });
      sendEntry(entry);

      return;
    }

    // The entry is dropped after the deadline and not at it, so a flush() with the same deadline ends first and gives its
    // own warning.
    const deadline = Date.now() + waitCapMs;
    let resolvedId: unknown = t0;

    if (isPromiseLike(t0)) {
      const TIMEOUT = Symbol("timeout");
      let timer: ReturnType<typeof setTimeout> | undefined;

      const timeoutPromise = new Promise<typeof TIMEOUT>((resolve) => {
        timer = setTimeout(() => {
          resolve(TIMEOUT);
        }, waitCapMs + POLL_INTERVAL_MS);
      });

      try {
        const raced = await Promise.race([
          Promise.resolve(t0),
          timeoutPromise,
        ]);

        if (raced === TIMEOUT) {
          dropEntry(entry);

          return;
        }

        resolvedId = raced;
        entry.resolvedTransactionId = resolvedId;
      } catch {
        // Rejected transactionID promise: treat as cleared and flush immediately.
        sendEntry(entry);

        return;
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }

      if (!resolvedId) {
        await new Promise<void>((resolve) => {
          queueMicrotask(resolve);
        });
        sendEntry(entry);

        return;
      }
    }

    while (
      entry.req.transactionID === t0 ||
      entry.req.transactionID === resolvedId
    ) {
      if (Date.now() > deadline) {
        dropEntry(entry);

        return;
      }

      await sleep(POLL_INTERVAL_MS);
    }

    sendEntry(entry);
  }

  /** Needs `afterCommitPlugin()`. */
  function addToTransaction(
    req: PayloadRequest,
    batch: WireBatch,
    meta: BatchMeta,
  ): void {
    const traceId = currentTraceId();
    const shared = transactionValue(req, BATCH, () =>
      createTargetSet({ tags: [], paths: [] }, meta),
    );

    if (shared) {
      mergeTargets(shared, batch, meta, traceId);
      runAfterCommit(req, BATCH, () => lane.push(shared));

      return;
    }

    // There is no open transaction to share a batch: its COMMIT was sent already, or it is still beginning. A symbol of
    // its own, because a callback under a key that has started does not run again.
    const targets = createTargetSet(batch, meta, traceId);
    let isStarted = false;
    const startOnce = (): void => {
      if (!isStarted) {
        isStarted = true;
        lane.push(targets);
      }
    };

    // runAfterCommit discards the callback without a trace when a thenable transactionID rejects. Match the polling
    // path, which treats a rejected ID as cleared and sends immediately.
    if (isPromiseLike(req.transactionID)) {
      Promise.resolve(req.transactionID).then(undefined, startOnce);
    }

    runAfterCommit(
      req,
      Symbol("@nexload-sdk/payload-revalidate/late"),
      startOnce,
    );
  }

  return {
    add(req: PayloadRequest, batch: WireBatch, meta: BatchMeta): void {
      // Here and not when the batch leaves: one that waited while a flush() gave up must not hold the process again.
      lane.hold();

      if (req.transactionID && isAfterCommitInstalled(req.payload)) {
        addToTransaction(req, batch, meta);

        return;
      }

      const existing = entriesByReq.get(req);

      if (existing && isSameTransaction(existing, req.transactionID)) {
        mergeTargets(existing.targets, batch, meta, currentTraceId());

        return;
      }

      const entry: BatchEntry = {
        req,
        transactionId: req.transactionID,
        resolvedTransactionId: undefined,
        targets: createTargetSet(batch, meta, currentTraceId()),
        waiter: Promise.resolve(),
      };

      if (isPromiseLike(entry.transactionId)) {
        Promise.resolve(entry.transactionId).then(
          (id) => {
            entry.resolvedTransactionId = id;
          },
          () => {},
        );
      }

      entriesByReq.set(req, entry);
      pendingEntries.add(entry);
      entry.waiter = waitForTransactionAndFlush(entry);
    },

    async idle(): Promise<void> {
      while (pendingEntries.size > 0) {
        await Promise.all(Array.from(pendingEntries, ({ waiter }) => waiter));
      }
    },

    get isIdle(): boolean {
      return pendingEntries.size === 0;
    },

    get dropped(): number {
      return dropped;
    },
  };
}
