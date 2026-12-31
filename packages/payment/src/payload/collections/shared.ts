import type { Access } from "payload";

import type { AdapterDescriptor } from "../../adapter/types.js";

export const CARD_TO_CARD_TYPE = "card-to-card";

export const paymentEventNames = [
  "onInvoicePaid",
  "onInvoicePaidLate",
  "onInvoiceRefunded",
  "onInvoicePartiallyRefunded",
  "onInvoiceDelivered",
  "onAttemptFailed",
  "onCardToCardSubmitted",
  "onCardToCardRejected",
  "onCardToCardReviewOverdue",
  "onTaskFailed",
] as const;

export type PaymentEventName = (typeof paymentEventNames)[number];

export type CollectionAccess = {
  admin: Access;
  /** Admins read everything; owners read rows whose `ownerPath` is them. */
  adminOrOwner: (ownerPath: string) => Access;
  nobody: Access;
};

/** What the collection factories need from the plugin. */
export type CollectionContext = {
  access: CollectionAccess;
  ownerCollection: string;
  /** Auth collection admin actions (`reviewedBy`, `recordedBy`) point to. */
  reviewerCollection: string;
  methodTypes: readonly AdapterDescriptor[];
  cardToCardEnabled: boolean;
  /** Whether the "Test connection" button is on: the host told where API answers it. */
  connectionTestEnabled: boolean;
  receiptUploadCollection: string | undefined;
  sealPublicKey: string;
  /** Age after which a paid invoice's pending delivery counts as overdue (the "Delivery overdue" filter). */
  overdueDeliveryMs: number;
};
