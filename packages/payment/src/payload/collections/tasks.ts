import type { CollectionConfig } from "payload";

import type { CollectionContext } from "./shared.js";

import { TaskKindSchema } from "../../contract/schemas.js";
import { taskRetryActionField } from "./admin-components.js";
import { ADMIN_GROUP, jsonField, readOnlyDate } from "./fields.js";

export const TASKS_SLUG = "payment-tasks";

/**
 * Outbound provider work CMS cannot do itself; API's worker claims it with a lease on `claimedAt`.
 * `runAfter` is when the task may next be claimed: a retry pushes it out, so a backed-off task never holds a claim slot.
 * `tries` counts the calls that failed, `polls` the answers "accepted, not final", and `claims` how often the task was
 * handed out since its last report. Null in the last two, on rows from before these columns, counts as 0.
 */
export function tasksCollection({ access }: CollectionContext): CollectionConfig {
  return {
    slug: TASKS_SLUG,
    // Nobody edits a row here, and each update would look for a lock.
    lockDocuments: false,
    admin: { group: ADMIN_GROUP, defaultColumns: ["id", "kind", "attempt", "status", "tries", "updatedAt"] },
    access: { read: access.admin, create: access.nobody, update: access.nobody, delete: access.nobody },
    fields: [
      { name: "kind", type: "select", required: true, options: [...TaskKindSchema.options] },
      { name: "attempt", type: "relationship", relationTo: "payment-attempts", required: true, index: true },
      jsonField("payload"),
      { name: "status", type: "select", required: true, defaultValue: "queued", index: true, options: ["queued", "claimed", "succeeded", "failed"] },
      readOnlyDate("claimedAt", { index: true }),
      {
        name: "runAfter",
        type: "date",
        index: true,
        defaultValue: () => new Date().toISOString(),
        admin: { readOnly: true, date: { pickerAppearance: "dayAndTime" } },
      },
      { name: "tries", type: "number", required: true, defaultValue: 0, min: 0, admin: { readOnly: true } },
      { name: "claims", type: "number", defaultValue: 0, admin: { readOnly: true } },
      { name: "polls", type: "number", defaultValue: 0, admin: { readOnly: true } },
      { name: "lastError", type: "text", admin: { readOnly: true } },
      jsonField("result"),
      taskRetryActionField(),
    ],
  };
}
