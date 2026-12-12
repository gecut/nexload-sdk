import type { CollectionConfig } from "payload";

import type { createAccess } from "../access.js";

import { ADMIN_GROUP, jsonField, moneyField } from "./fields.js";

export const REFUNDS_SLUG = "payment-refunds";

export function refundsCollection(access: ReturnType<typeof createAccess>, reviewerCollection: string): CollectionConfig {
  return {
    slug: REFUNDS_SLUG,
    admin: { group: ADMIN_GROUP, defaultColumns: ["id", "invoice", "amount", "kind", "status", "createdAt"] },
    // Refunds are recorded through admin actions, never the collection API.
    access: { read: access.admin, create: access.nobody, update: access.nobody, delete: access.nobody },
    fields: [
      { name: "invoice", type: "relationship", relationTo: "payment-invoices", required: true, index: true },
      { name: "attempt", type: "relationship", relationTo: "payment-attempts", required: true, index: true },
      moneyField("amount", { required: true }),
      { name: "reason", type: "textarea" },
      { name: "kind", type: "select", required: true, options: ["manual", "provider"] },
      { name: "status", type: "select", required: true, defaultValue: "recorded", index: true, options: ["recorded", "queued", "succeeded", "failed"] },
      { name: "recordedBy", type: "relationship", relationTo: reviewerCollection },
      jsonField("providerData"),
    ],
  };
}
