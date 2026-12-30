import type { PayloadRequest, TaskConfig } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { claimUnset } from "@nexload-sdk/payload-db";

import type { StoredAttempt } from "../attempts/attempt-api.js";
import type { TaskSchedule } from "../options.js";

import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { METHODS_SLUG } from "../collections/methods.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
import { withTransaction } from "../db/transactions.js";
import { writeEvent } from "../events/events.js";

export const REVIEW_OVERDUE_TASK_SLUG = "payment-card-review-overdue";

const HOUR_MS = 3_600_000;

type Pending = StoredAttempt & { submittedAt?: string | null };

/** `reviewDeadlineHours` per method id. A deleted method, or one without a deadline, has none. */
async function deadlines(req: PayloadRequest, methodIds: (string | number)[]): Promise<Map<string, number>> {
  if (methodIds.length === 0) return new Map();

  const methods = await req.payload.find({
    collection: METHODS_SLUG as never,
    where: { id: { in: methodIds } },
    limit: 0,
    pagination: false,
    depth: 0,
    overrideAccess: true,
    req,
  });
  const out = new Map<string, number>();

  for (const method of methods.docs as { id: string | number; reviewDeadlineHours?: number | null }[]) {
    if (typeof method.reviewDeadlineHours === "number" && method.reviewDeadlineHours > 0) out.set(String(method.id), method.reviewDeadlineHours);
  }

  return out;
}

/** Marks the attempt notified and writes the event, once: the conditional marker lets one run win. */
async function notifyOverdue(req: PayloadRequest, attempt: Pending, hours: number, now: Date): Promise<boolean> {
  return withTransaction(req, async () => {
    const claimed = await claimUnset(req, ATTEMPTS_SLUG, attempt.id, "overdueNotifiedAt", now.toISOString(), ["awaiting-review"]);

    if (claimed) {
      await writeEvent(req, "onCardToCardReviewOverdue", attempt.invoice, {
        attemptId: String(attempt.id),
        submittedAt: attempt.submittedAt,
        reviewDeadlineHours: hours,
      });
    }

    return claimed;
  });
}

/**
 * Internal job (no network): writes `onCardToCardReviewOverdue` once for each card-to-card attempt
 * still `awaiting-review` past its method's `reviewDeadlineHours`, counted from submission (spec
 * 7.3 step 4). Methods without a deadline never alert. It scans every unnotified submission under
 * review, a human review queue that stays small. It runs on `schedule`, or when the host queues it.
 */
export function reviewOverdueTask(logger: Logger, schedule: TaskSchedule): TaskConfig {
  return {
    ...schedule,
    slug: REVIEW_OVERDUE_TASK_SLUG,
    label: "Alert overdue card-to-card reviews",
    handler: async ({ req }) => {
      const now = new Date();
      const pending = await req.payload.find({
        collection: ATTEMPTS_SLUG as never,
        where: {
          and: [
            { status: { equals: "awaiting-review" } },
            { "methodSnapshot.type": { equals: CARD_TO_CARD_TYPE } },
            { overdueNotifiedAt: { exists: false } },
            { submittedAt: { exists: true } },
          ],
        },
        sort: "submittedAt",
        limit: 0,
        pagination: false,
        depth: 0,
        overrideAccess: true,
        req,
      });
      const attempts = pending.docs as unknown as Pending[];
      const methodIds = [...new Set(attempts.flatMap((attempt) => (attempt.method == null ? [] : [attempt.method])))];
      const hoursByMethod = await deadlines(req, methodIds);
      let notified = 0;

      for (const attempt of attempts) {
        const hours = attempt.method == null ? undefined : hoursByMethod.get(String(attempt.method));
        const submittedAt = attempt.submittedAt ? new Date(attempt.submittedAt).getTime() : Number.NaN;

        if (hours === undefined || !(submittedAt + hours * HOUR_MS <= now.getTime())) continue;
        if (await notifyOverdue(req, attempt, hours, now)) notified += 1;
      }

      if (notified > 0) {
        logger.info({ event: "payment.card_to_card.overdue_scanned", scanned: attempts.length, notified }, "Overdue card-to-card reviews alerted");
      }

      return { output: {} };
    },
  };
}
