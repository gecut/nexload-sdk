import type { PayloadRequest } from "payload";

import { setImmediate } from "node:timers/promises";

import type { Logger } from "@nexload-sdk/logger";

import {
  isAfterCommitInstalled,
  runAfterCommit,
  transactionValue,
} from "@nexload-sdk/payload-hooks";

import type { TargetSet } from "./target-set.js";
import type { BatchMeta, Transport, WireBatch } from "./types.js";

import { createTargetSet, mergeTargets, toWireBatch } from "./target-set.js";
import { chunkBatch } from "./wire.js";

export type { BatchMeta };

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    "then" in value &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

/**
 * Creates a batcher that collects targets while a transaction is open and sends them after it has ended.
 *
 * With `afterCommitPlugin()` there is one batch per transaction, sent after its commit and never after a rollback.
 * Without it, or without a transaction, there is one batch per request object, sent when Payload clears the
 * `transactionID` of that object, and dropped when that takes longer than `waitCapMs`.
 */
export function createBatcher(options: {
  transport: Transport;
  logger: Logger;
  waitCapMs: number;
}): {
  add(req: PayloadRequest, batch: WireBatch, meta: BatchMeta): void;
  flush(deadline?: number): Promise<void>;
} {
  const { transport, logger, waitCapMs } = options;
  // A symbol, so two batchers never share a batch, also when they come from two copies of this package.
  const BATCH = Symbol("@nexload-sdk/payload-revalidate/batch");
  const entriesByReq = new WeakMap<PayloadRequest, BatchEntry>();
  const pendingEntries = new Set<BatchEntry>();
  const inFlightSends = new Set<Promise<void>>();

  async function sendTargets(targets: TargetSet): Promise<void> {
    const { meta } = targets;
    const wireBatch = toWireBatch(targets);
    let failedChunks = 0;
    let firstError: unknown;

    for (const chunk of chunkBatch(wireBatch)) {
      try {
        await transport(chunk, meta);
      } catch (err) {
        failedChunks += 1;
        firstError ??= err;
      }
    }

    const fields = {
      event: "revalidate.batch.flushed",
      ...meta,
      tagCount: wireBatch.tags.length,
      pathCount: wireBatch.paths.length,
    };

    if (failedChunks === 0) {
      logger.info({ ...fields, outcome: "ok" }, "revalidate.batch.flushed");
    } else {
      logger.error(
        { ...fields, outcome: "failed", err: firstError },
        "revalidate.batch.flushed",
      );
    }
  }

  /** Begins to send and returns at once, so that a commit does not wait for HTTP. `flush()` waits for the send. */
  function start(targets: TargetSet): void {
    // sendTargets catches the errors of the transport itself, so this one is unexpected.
    const send = sendTargets(targets).catch((err: unknown) => {
      logger.error(
        {
          event: "revalidate.batch.flushed",
          ...targets.meta,
          outcome: "failed",
          err,
        },
        "revalidate.batch.flushed",
      );
    });
    const cleanup = () => {
      inFlightSends.delete(send);
    };

    inFlightSends.add(send);
    send.then(cleanup, cleanup);
  }

  function forgetEntry(entry: BatchEntry): void {
    if (entriesByReq.get(entry.req) === entry) {
      entriesByReq.delete(entry.req);
    }

    pendingEntries.delete(entry);
  }

  function sendEntry(entry: BatchEntry): void {
    forgetEntry(entry);
    start(entry.targets);
  }

  function dropEntry(entry: BatchEntry): void {
    forgetEntry(entry);
    logger.warn(
      {
        event: "revalidate.batch.dropped",
        ...entry.targets.meta,
        tagCount: entry.targets.tags.size,
        pathCount: entry.targets.paths.size,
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
    const shared = transactionValue(req, BATCH, () =>
      createTargetSet({ tags: [], paths: [] }, meta),
    );

    if (shared) {
      mergeTargets(shared, batch, meta);
      runAfterCommit(req, BATCH, () => start(shared));

      return;
    }

    // There is no open transaction to share a batch: its COMMIT was sent already, or it is still beginning. A symbol of
    // its own, because a callback under a key that has started does not run again.
    const targets = createTargetSet(batch, meta);
    let isStarted = false;
    const startOnce = (): void => {
      if (!isStarted) {
        isStarted = true;
        start(targets);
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
      if (req.transactionID && isAfterCommitInstalled(req.payload)) {
        addToTransaction(req, batch, meta);

        return;
      }

      const existing = entriesByReq.get(req);

      if (existing && isSameTransaction(existing, req.transactionID)) {
        mergeTargets(existing.targets, batch, meta);

        return;
      }

      const entry: BatchEntry = {
        req,
        transactionId: req.transactionID,
        resolvedTransactionId: undefined,
        targets: createTargetSet(batch, meta),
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

    async flush(customDeadline?: number): Promise<void> {
      const deadline = customDeadline ?? Date.now() + waitCapMs;

      // A callback that payload-hooks has scheduled, but not started, counts too.
      await setImmediate();

      while (pendingEntries.size > 0 || inFlightSends.size > 0) {
        const remaining = deadline - Date.now();

        if (remaining <= 0) {
          logger.warn(
            { event: "revalidate.flush.timeout", outcome: "timeout" },
            "revalidate.flush.timeout",
          );

          return;
        }

        const tasks: Array<Promise<unknown>> = [
          ...Array.from(pendingEntries, (entry) => entry.waiter),
          ...inFlightSends,
        ];

        let timer: ReturnType<typeof setTimeout> | undefined;
        const timedOut = await Promise.race([
          Promise.allSettled(tasks).then(() => false),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(true), remaining);
          }),
        ]);

        if (timer !== undefined) {
          clearTimeout(timer);
        }

        if (timedOut) {
          logger.warn(
            { event: "revalidate.flush.timeout", outcome: "timeout" },
            "revalidate.flush.timeout",
          );

          return;
        }
      }
    },
  };
}
