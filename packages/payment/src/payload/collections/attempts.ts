import type { CollectionBeforeChangeHook, CollectionConfig, Field } from "payload";

import type { CollectionContext } from "./shared.js";

import { AttemptStatusSchema } from "../../contract/schemas.js";
import { cardReviewActionsField, savedFiltersComponent } from "./admin-components.js";
import { ADMIN_GROUP, jsonField, moneyField, readOnlyDate } from "./fields.js";

export const ATTEMPTS_SLUG = "payment-attempts";

function relationId(value: unknown): string | number | undefined {
  if (typeof value === "string" || typeof value === "number") return value;
  if (value !== null && typeof value === "object" && "id" in value) return (value as { id: string | number }).id;

  return undefined;
}

/** The value of `authorityKey`: null until an authority is set, so attempts without one never collide. */
export function authorityKeyOf(type: string | undefined, authority: string | null | undefined): string | null {
  return typeof authority === "string" && authority.length > 0 && typeof type === "string" ? `${type}:${authority}` : null;
}

/**
 * Derived unique keys:
 * - `idempotencyScope = "<invoiceId>:<idempotencyKey>"` makes the idempotency key unique per invoice.
 * - `authorityKey = "<methodSnapshot.type>:<authority>"` makes the authority unique per provider.
 */
const setDerivedKeys: CollectionBeforeChangeHook = ({ data, originalDoc }) => {
  const invoice = relationId(data.invoice ?? originalDoc?.invoice);
  const key = (data.idempotencyKey ?? originalDoc?.idempotencyKey) as string | undefined;

  if (invoice !== undefined && typeof key === "string") data.idempotencyScope = `${invoice}:${key}`;

  const type = ((data.methodSnapshot as { type?: unknown } | undefined)?.type ??
    (originalDoc?.methodSnapshot as { type?: unknown } | undefined)?.type) as string | undefined;
  const authority = ("authority" in data ? data.authority : originalDoc?.authority) as string | null | undefined;

  data.authorityKey = authorityKeyOf(type, authority);

  return data;
};

export function attemptsCollection({ access, receiptUploadCollection, reviewerCollection }: CollectionContext): CollectionConfig {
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
    // When the customer submitted the claim; the review deadline counts from it.
    readOnlyDate("submittedAt"),
    // Set once when `onCardToCardReviewOverdue` is written, so the alert fires once per attempt.
    readOnlyDate("overdueNotifiedAt"),
    ...(receiptUploadCollection === undefined
      ? []
      : [
          // Unique, so two concurrent submits cannot link one receipt to two attempts. Unset stays
          // allowed on many rows: SQLite and PostgreSQL unique indexes treat NULLs as distinct.
          { name: "receipt", type: "upload", relationTo: receiptUploadCollection, unique: true } satisfies Field,
        ]),
    { name: "reviewedBy", type: "relationship", relationTo: reviewerCollection },
    readOnlyDate("reviewedAt"),
    { name: "rejectReason", type: "textarea" },
    cardReviewActionsField(),
  ];

  return {
    slug: ATTEMPTS_SLUG,
    // Nobody edits a row here, and each update would look for a lock.
    lockDocuments: false,
    admin: {
      group: ADMIN_GROUP,
      defaultColumns: ["id", "invoice", "methodSnapshot", "payableAmount", "status", "createdAt"],
      components: { beforeListTable: [savedFiltersComponent([{ label: "Awaiting review", kind: "awaiting-review" }])] },
    },
    access: { read: access.adminOrOwner("invoice.owner"), create: access.nobody, update: access.nobody, delete: access.nobody },
    hooks: { beforeChange: [setDerivedKeys] },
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
          // Where the payment was started. Null on rows from before this column: they use the mode of the method.
          { name: "mode", type: "text", admin: { readOnly: true } },
        ],
      },
      moneyField("baseAmount", { required: true }),
      moneyField("adjustmentAmount", { required: true, allowNegative: true }),
      moneyField("payableAmount", { required: true }),
      { name: "idempotencyKey", type: "text", required: true },
      { name: "idempotencyScope", type: "text", required: true, unique: true, admin: { readOnly: true } },
      { name: "authority", type: "text", index: true },
      {
        name: "authorityKey",
        type: "text",
        unique: true,
        access: { create: () => false, update: () => false },
        admin: { hidden: true, readOnly: true },
      },
      jsonField("redirect"),
      jsonField("providerRef"),
      { name: "status", type: "select", required: true, defaultValue: "created", index: true, options: [...AttemptStatusSchema.options] },
      { name: "failureCode", type: "text" },
      readOnlyDate("expiresAt", { required: true, index: true }),
      // The reconcile clock (`attempts/clock.ts`): when CMS last gave out the redirect, when the worker may ask the
      // provider again, and how often it asked after the window. Null on rows from before these columns.
      readOnlyDate("redirectedAt"),
      readOnlyDate("nextReconcileAt", { index: true }),
      { name: "reconcileTries", type: "number", defaultValue: 0, admin: { readOnly: true } },
      ...cardToCardFields,
    ],
  };
}
