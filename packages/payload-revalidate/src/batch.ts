import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import {
  isAfterCommitInstalled,
  runAfterCommit,
} from "@nexload-sdk/payload-hooks";

import type { BatchMeta, Transport, WireBatch, WirePath } from "./types.js";

import { chunkBatch } from "./wire.js";

export type { BatchMeta };

type BatchEntry = {
  req: PayloadRequest;
  transactionId: unknown;
  resolvedTransactionId: unknown;
  tags: Set<string>;
  paths: Map<string, WirePath>;
  meta: BatchMeta;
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

let batcherSequence = 0;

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

const META_KEYS = ["collection", "global", "id"] as const;

function pickDefinedMeta(meta: BatchMeta): BatchMeta {
  const result: BatchMeta = {};

  if (meta.collection !== undefined) {
    result.collection = meta.collection;
  }

  if (meta.global !== undefined) {
    result.global = meta.global;
  }

  if (meta.id !== undefined) {
    result.id = meta.id;
  }

  return result;
}

function mergeMeta(target: BatchMeta, incoming: BatchMeta): void {
  for (const key of META_KEYS) {
    if (target[key] !== incoming[key]) {
      delete target[key];
    }
  }
}

function mergeIntoEntry(entry: BatchEntry, batch: WireBatch): void {
  for (const tag of batch.tags) {
    entry.tags.add(tag);
  }

  for (const pathTarget of batch.paths) {
    const key = `${pathTarget.type ?? ""}|${pathTarget.path}`;

    if (!entry.paths.has(key)) {
      entry.paths.set(key, pathTarget);
    }
  }
}

/**
 * Creates a per-request batcher that waits for Payload transactions to settle before sending.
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
  const entriesByReq = new WeakMap<PayloadRequest, BatchEntry>();
  const pendingEntries = new Set<BatchEntry>();
  const inFlightSends = new Set<Promise<void>>();
  const batcherId = ++batcherSequence;
  let entrySequence = 0;

  async function doFlush(entry: BatchEntry): Promise<void> {
    if (entriesByReq.get(entry.req) === entry) {
      entriesByReq.delete(entry.req);
    }

    pendingEntries.delete(entry);

    const wireBatch: WireBatch = {
      tags: [...entry.tags],
      paths: [...entry.paths.values()],
    };

    if (wireBatch.tags.length === 0 && wireBatch.paths.length === 0) {
      return;
    }

    const chunks = chunkBatch(wireBatch);
    const sendPromise = (async () => {
      let failedChunks = 0;
      let firstError: unknown;

      for (const chunk of chunks) {
        try {
          await transport(chunk, entry.meta);
        } catch (err) {
          failedChunks += 1;
          firstError ??= err;
        }
      }

      if (failedChunks === 0) {
        logger.info(
          {
            event: "revalidate.batch.flushed",
            ...entry.meta,
            tagCount: wireBatch.tags.length,
            pathCount: wireBatch.paths.length,
            outcome: "ok",
          },
          "revalidate.batch.flushed",
        );
      } else {
        logger.error(
          {
            event: "revalidate.batch.flushed",
            ...entry.meta,
            tagCount: wireBatch.tags.length,
            pathCount: wireBatch.paths.length,
            outcome: "failed",
            err: firstError,
          },
          "revalidate.batch.flushed",
        );
      }
    })();

    inFlightSends.add(sendPromise);
    const cleanup = () => {
      inFlightSends.delete(sendPromise);
    };

    sendPromise.then(cleanup, cleanup);
    await sendPromise;
  }

  function dropEntry(entry: BatchEntry): void {
    if (entriesByReq.get(entry.req) === entry) {
      entriesByReq.delete(entry.req);
    }

    pendingEntries.delete(entry);
    logger.warn(
      {
        event: "revalidate.batch.dropped",
        ...entry.meta,
        tagCount: entry.tags.size,
        pathCount: entry.paths.size,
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
      await doFlush(entry);

      return;
    }

    const deadline = Date.now() + waitCapMs;
    let resolvedId: unknown = t0;

    if (isPromiseLike(t0)) {
      const remaining = deadline - Date.now();

      if (remaining <= 0) {
        dropEntry(entry);

        return;
      }

      const TIMEOUT = Symbol("timeout");
      let timer: ReturnType<typeof setTimeout> | undefined;

      const timeoutPromise = new Promise<typeof TIMEOUT>((resolve) => {
        timer = setTimeout(() => {
          resolve(TIMEOUT);
        }, remaining);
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
        await doFlush(entry);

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
        await doFlush(entry);

        return;
      }
    }

    while (
      entry.req.transactionID === t0 ||
      entry.req.transactionID === resolvedId
    ) {
      if (Date.now() >= deadline) {
        dropEntry(entry);

        return;
      }

      await sleep(POLL_INTERVAL_MS);
    }

    await doFlush(entry);
  }

  return {
    add(req: PayloadRequest, batch: WireBatch, meta: BatchMeta): void {
      const existing = entriesByReq.get(req);

      if (existing && isSameTransaction(existing, req.transactionID)) {
        mergeIntoEntry(existing, batch);
        mergeMeta(existing.meta, meta);

        return;
      }

      const entry: BatchEntry = {
        req,
        transactionId: req.transactionID,
        resolvedTransactionId: undefined,
        tags: new Set<string>(),
        paths: new Map<string, WirePath>(),
        meta: pickDefinedMeta(meta),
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

      mergeIntoEntry(entry, batch);
      entriesByReq.set(req, entry);

      if (req.transactionID && isAfterCommitInstalled(req.payload)) {
        // Commit-aware mode: afterCommitPlugin fires the callback exactly once
        // after the adapter committed and never after a rollback. The send is
        // started without awaiting it so the commit does not wait on HTTP;
        // flush() waits for it through inFlightSends.
        let sendStarted = false;
        const sendOnce = (): void => {
          if (sendStarted) {
            return;
          }

          sendStarted = true;
          // doFlush catches transport failures itself; this handler only
          // covers an unexpected throw so it cannot become an unhandled
          // rejection.
          doFlush(entry).catch((err: unknown) => {
            logger.error(
              {
                event: "revalidate.batch.flushed",
                ...entry.meta,
                outcome: "failed",
                err,
              },
              "revalidate.batch.flushed",
            );
          });
        };

        // runAfterCommit discards the callback without a trace when a
        // thenable transactionID rejects. Match the polling path, which
        // treats a rejected ID as cleared and sends immediately.
        if (isPromiseLike(req.transactionID)) {
          Promise.resolve(req.transactionID).then(undefined, sendOnce);
        }

        entrySequence += 1;
        runAfterCommit(
          req,
          `payload-revalidate:${batcherId}:${entrySequence}`,
          sendOnce,
        );

        return;
      }

      pendingEntries.add(entry);
      entry.waiter = waitForTransactionAndFlush(entry);
    },

    async flush(customDeadline?: number): Promise<void> {
      const deadline = customDeadline ?? Date.now() + waitCapMs;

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
