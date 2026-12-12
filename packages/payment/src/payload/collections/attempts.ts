import type { CollectionBeforeChangeHook, CollectionConfig, Field } from "payload";

import type { createAccess } from "../access.js";
import type { ResolvedPaymentOptions } from "../options.js";

import { AttemptStatusSchema } from "../../contract/schemas.js";
import { ADMIN_GROUP, jsonField, moneyField, readOnlyDate } from "./fields.js";

export const ATTEMPTS_SLUG = "payment-attempts";

function relationId(value: unknown): string | number | undefined {
  if (typeof value === "string" || typeof value === "number") return value;
  if (value !== null && typeof value === "object" && "id" in value) return (value as { id: string | number }).id;

  return undefined;
}

/** `idempotencyScope = "<invoiceId>:<idempotencyKey>"` with a unique index makes the key unique per invoice. */
const setIdempotencyScope: CollectionBeforeChangeHook = ({ data, originalDoc }) => {
  const invoice = relationId(data.invoice ?? originalDoc?.invoice);
  const key = (data.idempotencyKey ?? originalDoc?.idempotencyKey) as string | undefined;

  if (invoice !== undefined && typeof key === "string") data.idempotencyScope = `${invoice}:${key}`;

  return data;
};

export function attemptsCollection(
  options: ResolvedPaymentOptions,
  access: ReturnType<typeof createAccess>,
  reviewerCollection: string,
): CollectionConfig {
  const cardToCardFields: Field[] = [
    {
      name: "destinationCard",
      type: "group",
      fields: [
        { name: "number", type: "text" },
        { name: "holderName", type: "text" },
        { name: "bankName", type: "text" },
      ],
    },
    { name: "trackingCode", type: "text" },
    { name: "payerCardLast4", type: "text" },
    readOnlyDate("paidAtClaimed"),
    ...(options.receiptUploadCollection === undefined
      ? []
      : [{ name: "receipt", type: "upload", relationTo: options.receiptUploadCollection } satisfies Field]),
    { name: "reviewedBy", type: "relationship", relationTo: reviewerCollection },
    readOnlyDate("reviewedAt"),
    { name: "rejectReason", type: "textarea" },
  ];

  return {
    slug: ATTEMPTS_SLUG,
    admin: { group: ADMIN_GROUP, defaultColumns: ["id", "invoice", "methodSnapshot", "payableAmount", "status", "createdAt"] },
    access: { read: access.adminOrOwner("invoice.owner"), create: access.nobody, update: access.nobody, delete: access.nobody },
    hooks: { beforeChange: [setIdempotencyScope] },
    fields: [
      { name: "invoice", type: "relationship", relationTo: "payment-invoices", required: true, index: true },
      // Optional so a deleted method leaves the attempt intact; methodSnapshot keeps the history.
      { name: "method", type: "relationship", relationTo: "payment-methods", index: true },
      {
        name: "methodSnapshot",
        type: "group",
        fields: [
          { name: "type", type: "text", required: true },
          { name: "title", type: "text", required: true },
          { name: "adjustmentPercent", type: "number", required: true },
        ],
      },
      moneyField("baseAmount", { required: true }),
      moneyField("adjustmentAmount", { required: true, allowNegative: true }),
      moneyField("payableAmount", { required: true }),
      { name: "idempotencyKey", type: "text", required: true },
      { name: "idempotencyScope", type: "text", required: true, unique: true, admin: { readOnly: true } },
      { name: "authority", type: "text", index: true },
      jsonField("redirect"),
      jsonField("providerRef"),
      { name: "status", type: "select", required: true, defaultValue: "created", index: true, options: [...AttemptStatusSchema.options] },
      { name: "failureCode", type: "text" },
      readOnlyDate("expiresAt", { required: true, index: true }),
      ...cardToCardFields,
    ],
  };
}
