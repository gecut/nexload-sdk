import type { TaskConfig } from "payload";

import { EVENTS_SLUG } from "../collections/events.js";
import { dispatchEvent } from "./events.js";
import { getEventRuntime } from "./runtime.js";

export const REDISPATCH_TASK_SLUG = "payment-redispatch-events";

const MIN_AGE_MS = 60_000;
const BATCH_SIZE = 50;

/**
 * Internal job (no network): re-dispatches events still undispatched whose last change (creation or
 * failed attempt) is over 60 s old, 50 per run. Fewest tries first, so events that keep failing back off
 * and cannot starve fresh ones. The host schedules it.
 */
export function redispatchEventsTask(): TaskConfig {
  return {
    slug: REDISPATCH_TASK_SLUG,
    label: "Redispatch payment events",
    handler: async ({ req }) => {
      const { payload } = req;
      const runtime = getEventRuntime(payload);
      const cutoff = new Date(Date.now() - MIN_AGE_MS).toISOString();
      const pending = await payload.find({
        collection: EVENTS_SLUG as never,
        where: { and: [{ dispatchedAt: { exists: false } }, { updatedAt: { less_than: cutoff } }] },
        sort: ["tries", "createdAt"],
        limit: BATCH_SIZE,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      });
      let dispatched = 0;

      for (const event of pending.docs as { id: string | number }[]) {
        if (await dispatchEvent(payload, event.id, runtime)) dispatched += 1;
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
