import type { CollectionConfig } from "payload";

import type { CollectionContext } from "./shared.js";

import { ADMIN_GROUP, jsonField, moneyField } from "./fields.js";

export const REFUNDS_SLUG = "payment-refunds";

export function refundsCollection({ access, reviewerCollection }: CollectionContext): CollectionConfig {
  return {
    slug: REFUNDS_SLUG,
    // Nobody edits a row here, and each update would look for a lock.
    lockDocuments: false,
    admin: { group: ADMIN_GROUP, defaultColumns: ["id", "invoice", "amount", "kind", "status", "createdAt"] },
    // Refunds are recorded through admin actions, never the collection API.
    access: { read: access.admin, create: access.nobody, update: access.nobody, delete: access.nobody },
    fields: [
      { name: "invoice", type: "relationship", relationTo: "payment-invoices", required: true, index: true },
      { name: "attempt", type: "relationship", relationTo: "payment-attempts", required: true, index: true },
      // What is returned to the payer: the base share plus its pro-rata share of the method adjustment.
      moneyField("amount", { required: true }),
      // The base (pre-adjustment) share, so later refunds know how much of the base is left.
      moneyField("baseAmount", { required: true }),
      { name: "reason", type: "textarea" },
      { name: "kind", type: "select", required: true, options: ["manual", "provider"] },
      { name: "status", type: "select", required: true, defaultValue: "recorded", index: true, options: ["recorded", "queued", "succeeded", "failed"] },
      { name: "recordedBy", type: "relationship", relationTo: reviewerCollection },
      // Refunded invoice lines `{ id, quantity }`, when the admin named them.
      jsonField("items"),
      jsonField("providerData"),
      // `<invoiceId>:<key>` of a refund that was asked for with an idempotency key. Null without one; many rows can be null.
      { name: "idempotencyScope", type: "text", unique: true, admin: { hidden: true, readOnly: true } },
    ],
  };
}
