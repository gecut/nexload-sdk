import type { CollectionConfig } from "payload";

import type { CollectionContext } from "./shared.js";

import { ADMIN_GROUP, jsonField, readOnlyDate } from "./fields.js";
import { paymentEventNames } from "./shared.js";

export const EVENTS_SLUG = "payment-events";

/** Durable record of every event emitted to the host. `dispatchedAt` stays empty until a handler succeeds. */
export function eventsCollection({ access }: CollectionContext): CollectionConfig {
  return {
    slug: EVENTS_SLUG,
    admin: { group: ADMIN_GROUP, defaultColumns: ["id", "name", "invoice", "dispatchedAt", "tries"] },
    access: { read: access.admin, create: access.nobody, update: access.nobody, delete: access.nobody },
    fields: [
      { name: "name", type: "select", required: true, index: true, options: [...paymentEventNames] },
      { name: "invoice", type: "relationship", relationTo: "payment-invoices", index: true },
      jsonField("payload"),
      readOnlyDate("dispatchedAt", { index: true }),
      { name: "tries", type: "number", required: true, defaultValue: 0, min: 0, admin: { readOnly: true } },
      { name: "lastError", type: "text", admin: { readOnly: true } },
    ],
  };
}
