import type { PayloadRequest, Where } from "payload";

import { MESSAGES_SLUG } from "../collections/messages.js";
import { type SmsRetention, smsRuntime } from "./runtime.js";

export type PurgeSmsMessagesOptions = {
  /** Messages that one statement deletes at most. Default 500, at most 5000. */
  batchSize?: number;
  /** Statements that one call runs at most. Default 20. */
  maxBatches?: number;
};

/** `more`: messages past their time are left, because the call reached its bound. */
export type PurgeSmsMessagesResult = { deleted: number; more: boolean };

const DEFAULT_BATCH_SIZE = 500;
const DEFAULT_MAX_BATCHES = 20;
const MAX_BATCH_SIZE = 5000;

function readCount(name: keyof PurgeSmsMessagesOptions, value: number, max: number): number {
  if (!Number.isInteger(value) || value < 1 || value > max) throw new TypeError(`purgeSmsMessages: ${name} must be a whole number from 1 to ${max}.`);

  return value;
}

/** Finished messages whose last change is longer ago than the time of their status. */
function pastRetention({ sentMs, failedMs }: SmsRetention, now: number): Where {
  // A time longer than the age of the epoch keeps everything; a date before it would not compare as text.
  const before = (ms: number) => ({ updatedAt: { less_than: new Date(Math.max(0, now - ms)).toISOString() } });
  const times = [sentMs, failedMs].filter((ms) => ms !== undefined);
  const statuses: Where[] = [];

  if (sentMs !== undefined) statuses.push({ and: [{ status: { equals: "sent" } }, before(sentMs)] });
  if (failedMs !== undefined) statuses.push({ and: [{ status: { equals: "failed" } }, before(failedMs)] });

  // The first condition repeats the later limit, so that the index on `updatedAt` ends the search there.
  return { and: [before(Math.min(...times)), { or: statuses }] };
}

/**
 * Deletes `sent` and `failed` messages older than `retention` of `smsPlugin`, the oldest first, counted from their last change.
 * Nothing calls it: run it from a job of the host, and again while `more` is true. Throws a `TypeError` without `retention`.
 *
 * Call it outside a transaction: each batch is then stored on its own, and an error keeps the batches before it. The hooks of
 * `sms-messages` do not run. A deleted message frees its idempotency key. A relationship of the host to a deleted message
 * becomes empty. When that field is required, the database refuses to delete the message and the call throws, without the count
 * of the batches before it. Every later call throws too and no newer message is deleted, until that host row is gone.
 */
export async function purgeSmsMessages(req: PayloadRequest, options: PurgeSmsMessagesOptions = {}): Promise<PurgeSmsMessagesResult> {
  const { retention, logger } = smsRuntime(req, "purgeSmsMessages");

  if (!retention) throw new TypeError("purgeSmsMessages: smsPlugin has no retention option, so no message has an end.");

  const batchSize = readCount("batchSize", options.batchSize ?? DEFAULT_BATCH_SIZE, MAX_BATCH_SIZE);
  const maxBatches = readCount("maxBatches", options.maxBatches ?? DEFAULT_MAX_BATCHES, Number.MAX_SAFE_INTEGER);
  const { db } = req.payload;
  const collection = MESSAGES_SLUG as never;
  const startedAt = Date.now();
  const past = pastRetention(retention, startedAt);
  let deleted = 0;
  let more = true;

  for (let batch = 0; more && batch < maxBatches; batch++) {
    // One row more than the batch says whether another batch is needed.
    const found = (await db.find({ collection, where: past, sort: "updatedAt", limit: batchSize + 1, pagination: false, select: { id: true }, req })) as { docs: { id: string | number }[] };
    const ids = found.docs.slice(0, batchSize).map((doc) => doc.id);

    more = found.docs.length > batchSize;
    if (ids.length === 0) break;

    // The conditions again: an admin can queue a failed message again after the read.
    await db.deleteMany({ collection, where: { and: [{ id: { in: ids } }, past] }, req });

    const left = await db.count({ collection, where: { id: { in: ids } }, req });

    deleted += ids.length - left.totalDocs;
  }

  logger[deleted > 0 ? "info" : "debug"]({ event: "sms.messages.purged", deleted, more, durationMs: Date.now() - startedAt, outcome: "success" }, "Old SMS messages deleted");

  return { deleted, more };
}
