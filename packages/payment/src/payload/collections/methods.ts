import type { CollectionConfig } from "payload";

import { type SealedCredentialsField, sealedCredentialsField } from "@nexload-sdk/seal/payload";

import { PaymentError } from "../../core/errors.js";
import { PAYMENT_SEAL_PURPOSE } from "../../core/seal.js";
import { ADMIN_GROUP, moneyField } from "./fields.js";
import { CARD_TO_CARD_TYPE, type CollectionContext } from "./shared.js";

export const METHODS_SLUG = "payment-methods";

const ADJUSTMENT_MIN_EXCLUSIVE = -100;
const ADJUSTMENT_MAX = 100;

export function validateAdjustmentPercent(value: unknown): true | string {
  if (value === null || value === undefined) return true;
  if (typeof value !== "number" || !Number.isFinite(value)) return "Adjustment must be a number.";
  if (!(value > ADJUSTMENT_MIN_EXCLUSIVE && value <= ADJUSTMENT_MAX)) return "Adjustment must be above -100 and at most 100.";

  const hundredths = value * 100;

  if (Math.abs(hundredths - Math.round(hundredths)) > 1e-9) return "Adjustment allows at most two decimals.";

  return true;
}

/**
 * Sealed provider credentials: the shared seal field (input, stored token, flag) with one schema per
 * method type. Card-to-card has no schema, so the field hides for it. Without any provider method
 * type there is nothing to seal, so the collection has no credential fields.
 */
function credentialsPart(options: CollectionContext): SealedCredentialsField | undefined {
  if (options.methodTypes.length === 0) return undefined;

  return sealedCredentialsField({
    publicKey: options.sealPublicKey,
    purpose: PAYMENT_SEAL_PURPOSE,
    schemas: Object.fromEntries(options.methodTypes.map((descriptor) => [descriptor.type, descriptor.credentials])),
    discriminatorField: "type",
    clientComponent: "@nexload-sdk/payment/payload/client#SealedCredentialsField",
    rejectInput: (rejection) =>
      new PaymentError(
        "INVALID_CREDENTIALS",
        rejection.reason === "unknown-discriminator"
          ? { type: rejection.discriminator }
          : rejection.reason === "malformed-seal"
            ? { type: rejection.discriminator, reason: "malformed-seal" }
            : { type: rejection.discriminator, issues: rejection.issues },
      ),
  });
}

export function methodsCollection(options: CollectionContext): CollectionConfig {
  const { access } = options;
  const typeOptions = [
    ...options.methodTypes.map((descriptor) => descriptor.type),
    ...(options.cardToCardEnabled ? [CARD_TO_CARD_TYPE] : []),
  ];
  const isCardToCard = (data: Record<string, unknown> | undefined) => data?.type === CARD_TO_CARD_TYPE;
  const credentials = credentialsPart(options);

  return {
    slug: METHODS_SLUG,
    admin: { group: ADMIN_GROUP, useAsTitle: "title", defaultColumns: ["title", "type", "mode", "isEnabled", "sortOrder"] },
    defaultSort: "sortOrder",
    access: { read: access.admin, create: access.admin, update: access.admin, delete: access.admin },
    hooks: credentials ? { beforeChange: [credentials.hooks.beforeChange], afterRead: [credentials.hooks.afterRead] } : {},
    fields: [
      { name: "type", type: "select", required: true, index: true, options: typeOptions },
      { name: "title", type: "text", required: true },
      { name: "logo", type: "text", admin: { description: "Logo URL shown to customers." } },
      { name: "sortOrder", type: "number", defaultValue: 0, index: true },
      { name: "isEnabled", type: "checkbox", defaultValue: false, index: true },
      {
        name: "adjustmentPercent",
        type: "number",
        defaultValue: 0,
        required: true,
        validate: validateAdjustmentPercent,
        admin: { step: 0.01, description: "Percent added to (or, negative, taken off) the invoice amount. -100 < x <= 100." },
      },
      moneyField("minAmount"),
      moneyField("maxAmount"),
      { name: "mode", type: "select", required: true, defaultValue: "sandbox", options: ["sandbox", "live"] },
      ...(credentials?.fields ?? []),
      {
        name: "cards",
        type: "array",
        admin: { condition: isCardToCard },
        fields: [
          { name: "number", type: "text", required: true },
          { name: "holderName", type: "text", required: true },
          { name: "bankName", type: "text", required: true },
          { name: "isEnabled", type: "checkbox", defaultValue: true },
        ],
      },
      { name: "reviewDeadlineHours", type: "number", min: 1, admin: { condition: isCardToCard } },
    ],
  };
}
