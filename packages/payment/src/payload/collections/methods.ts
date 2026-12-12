import type { CollectionAfterReadHook, CollectionBeforeChangeHook, CollectionConfig } from "payload";

import type { createAccess } from "../access.js";

import { PaymentError } from "../../core/errors.js";
import { sealCredentials } from "../../seal/seal.js";
import { CARD_TO_CARD_TYPE, type ResolvedPaymentOptions } from "../options.js";
import { ADMIN_GROUP, moneyField } from "./fields.js";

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

function isEmptyInput(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/**
 * Validates `credentialsInput` with the selected type's descriptor schema, seals it with the
 * configured public key and drops the plaintext. An empty input keeps the stored blob unless the
 * type changes, which clears it. Only this
 * hook writes `sealedCredentials` and `hasCredentials`.
 */
function sealCredentialsHook(options: ResolvedPaymentOptions): CollectionBeforeChangeHook {
  return ({ data, operation, originalDoc }) => {
    const input: unknown = data.credentialsInput;

    delete data.credentialsInput;
    delete data.sealedCredentials;
    delete data.hasCredentials;

    if (isEmptyInput(input)) {
      const typeChanged = operation === "update" && data.type !== undefined && data.type !== originalDoc?.type;

      // Credentials sealed for one type are meaningless for another.
      if (typeChanged) data.sealedCredentials = null;
      if (operation === "create" || typeChanged) data.hasCredentials = false;

      return data;
    }

    const type = (data.type ?? originalDoc?.type) as string | undefined;
    const descriptor = options.methodTypes.find((candidate) => candidate.type === type);

    // Card-to-card and unknown types have no provider credentials to seal.
    if (!descriptor) throw new PaymentError("INVALID_CREDENTIALS", { type });

    const parsed = descriptor.credentials.safeParse(input);

    if (!parsed.success) {
      // Paths and issue codes only: issue messages and inputs may echo the secret.
      throw new PaymentError("INVALID_CREDENTIALS", {
        type,
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.map(String), code: issue.code })),
      });
    }

    data.sealedCredentials = sealCredentials(parsed.data, options.sealPublicKey);
    data.hasCredentials = true;

    return data;
  };
}

/** The blob never leaves CMS through Payload, whatever `overrideAccess` or `showHiddenFields` say. API gets it through operations. */
const stripSealedCredentials: CollectionAfterReadHook = ({ doc }) => {
  delete doc.sealedCredentials;
  delete doc.credentialsInput;

  return doc;
};

export function methodsCollection(options: ResolvedPaymentOptions, access: ReturnType<typeof createAccess>): CollectionConfig {
  const typeOptions = [
    ...options.methodTypes.map((descriptor) => descriptor.type),
    ...(options.cardToCardEnabled ? [CARD_TO_CARD_TYPE] : []),
  ];
  const isCardToCard = (data: Record<string, unknown> | undefined) => data?.type === CARD_TO_CARD_TYPE;

  return {
    slug: METHODS_SLUG,
    admin: { group: ADMIN_GROUP, useAsTitle: "title", defaultColumns: ["title", "type", "mode", "isEnabled", "sortOrder"] },
    defaultSort: "sortOrder",
    access: { read: access.admin, create: access.admin, update: access.admin, delete: access.admin },
    hooks: { beforeChange: [sealCredentialsHook(options)], afterRead: [stripSealedCredentials] },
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
      {
        name: "credentialsInput",
        type: "json",
        virtual: true,
        access: { read: () => false },
        admin: { condition: (data) => !isCardToCard(data), description: "Write-only. Leave empty to keep the stored credentials." },
      },
      {
        name: "sealedCredentials",
        type: "text",
        access: { read: () => false, create: () => false, update: () => false },
        admin: { hidden: true },
      },
      {
        name: "hasCredentials",
        type: "checkbox",
        defaultValue: false,
        access: { create: () => false, update: () => false },
        admin: { readOnly: true, condition: (data) => !isCardToCard(data) },
      },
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
