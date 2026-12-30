import type { CollectionConfig } from "payload";

import type { CollectionContext } from "./shared.js";

import { InvoiceStatusSchema } from "../../contract/schemas.js";
import { refundActionField, savedFiltersComponent } from "./admin-components.js";
import { ADMIN_GROUP, moneyField, readOnlyDate } from "./fields.js";

export const INVOICES_SLUG = "payment-invoices";

export const deliveryStatuses = ["not-required", "pending", "queued", "delivered", "failed"] as const;

export function invoicesCollection({ access, ownerCollection, overdueDeliveryMs }: CollectionContext): CollectionConfig {
  return {
    slug: INVOICES_SLUG,
    // Nobody edits a row here, and each update would look for a lock.
    lockDocuments: false,
    admin: {
      group: ADMIN_GROUP,
      defaultColumns: ["id", "owner", "amount", "status", "createdAt"],
      components: { beforeListTable: [savedFiltersComponent([{ label: "Delivery overdue", kind: "delivery-overdue", overdueDeliveryMs }])] },
    },
    // Writes go through payment operations and admin review actions, never the collection API.
    access: { read: access.adminOrOwner("owner"), create: access.nobody, update: access.nobody, delete: access.nobody },
    fields: [
      {
        name: "ref",
        type: "group",
        admin: { description: "The host entity this invoice pays for." },
        fields: [
          { name: "type", type: "text", required: true, index: true },
          // Not `id`: Payload drops a group field named `id` when it merges the stored doc into a partial update, which then fails validation.
          { name: "refId", type: "text", required: true, index: true },
        ],
      },
      { name: "owner", type: "relationship", relationTo: ownerCollection, required: true, index: true },
      moneyField("amount", { required: true }),
      {
        name: "items",
        type: "array",
        fields: [
          // Not `id`: Payload uses `id` as the array row's primary key, which must be unique table-wide.
          { name: "itemId", type: "text", required: true },
          { name: "title", type: "text", required: true },
          { name: "quantity", type: "number", required: true, min: 0 },
          moneyField("unitPrice", { required: true }),
        ],
      },
      { name: "status", type: "select", required: true, defaultValue: "open", index: true, options: [...InvoiceStatusSchema.options] },
      { name: "paidAttempt", type: "relationship", relationTo: "payment-attempts", admin: { readOnly: true } },
      readOnlyDate("paidAt"),
      moneyField("paidAmount"),
      moneyField("refundedAmount"),
      readOnlyDate("expiresAt"),
      {
        name: "delivery",
        type: "group",
        fields: [
          { name: "status", type: "select", required: true, defaultValue: "not-required", index: true, options: [...deliveryStatuses] },
          readOnlyDate("deliveredAt"),
          { name: "invoiceNumber", type: "text" },
        ],
      },
      refundActionField(),
    ],
  };
}
