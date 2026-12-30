import type { CollectionConfig } from "payload";

import type { CollectionContext } from "./shared.js";

import { ADMIN_GROUP, jsonField, moneyField, readOnlyDate } from "./fields.js";

export const VERIFICATIONS_SLUG = "payment-verifications";

/** Append-only provider verify/inquiry results. */
export function verificationsCollection({ access }: CollectionContext): CollectionConfig {
  return {
    slug: VERIFICATIONS_SLUG,
    // Nobody edits a row here, and each update would look for a lock.
    lockDocuments: false,
    admin: { group: ADMIN_GROUP, defaultColumns: ["id", "attempt", "provider", "outcome", "receivedAt"] },
    access: { read: access.admin, create: access.nobody, update: access.nobody, delete: access.nobody },
    fields: [
      { name: "attempt", type: "relationship", relationTo: "payment-attempts", required: true, index: true },
      { name: "provider", type: "text", required: true },
      { name: "authority", type: "text", index: true },
      { name: "outcome", type: "select", required: true, options: ["succeeded", "failed"] },
      moneyField("verifiedAmount"),
      { name: "refNumber", type: "text" },
      { name: "cardMasked", type: "text" },
      readOnlyDate("receivedAt", { required: true }),
      jsonField("providerData"),
      {
        name: "successKey",
        type: "text",
        unique: true,
        admin: { readOnly: true, description: "<provider>:<authority> on successful rows only; the unique index allows one success per authority." },
      },
    ],
  };
}
