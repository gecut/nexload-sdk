import type { TaskConfig, Where } from "payload";

import type { TaskSchedule } from "../options.js";

import { EVENTS_SLUG } from "../collections/events.js";
import { redispatchEvent } from "./events.js";
import { getEventRuntime } from "./runtime.js";

export const REDISPATCH_TASK_SLUG = "payment-redispatch-events";

const MIN_AGE_MS = 60_000;
const BATCH_SIZE = 50;

/** The events that are due: their next time has come, or they have none and their last change is over 60 s old. */
function dueAt(now: number): Where {
  return {
    and: [
      { dispatchedAt: { exists: false } },
      {
        or: [
          { nextDispatchAt: { less_than_equal: new Date(now).toISOString() } },
          { and: [{ nextDispatchAt: { exists: false } }, { updatedAt: { less_than: new Date(now - MIN_AGE_MS).toISOString() } }] },
        ],
      },
    ],
  };
}

/**
 * Internal job (no network): re-dispatches the undispatched events that are due, 50 per run. An event that fails
 * again waits twice as long as before, up to an hour, and is never given up. Fewest tries first, so events that keep
 * failing cannot starve fresh ones, and a handler that takes over 30 s counts as failed. It runs on `schedule`, or when the host queues it.
 */
export function redispatchEventsTask(schedule: TaskSchedule): TaskConfig {
  return {
    ...schedule,
    slug: REDISPATCH_TASK_SLUG,
    label: "Redispatch payment events",
    handler: async ({ req }) => {
      const { payload } = req;
      const runtime = getEventRuntime(payload);
      const pending = await payload.find({
        collection: EVENTS_SLUG as never,
        where: dueAt(Date.now()),
        sort: ["tries", "createdAt"],
        limit: BATCH_SIZE,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      });
      let dispatched = 0;

      for (const event of pending.docs as { id: string | number }[]) {
        if (await redispatchEvent(payload, event.id, runtime)) dispatched += 1;
      }

      if (pending.docs.length > 0) {
        runtime.logger.info(
          { event: "payment.event.redispatch.completed", scanned: pending.docs.length, dispatched, failed: pending.docs.length - dispatched },
          "Payment event redispatch finished",
        );
      }

      return { output: {} };
    },
  };
}
