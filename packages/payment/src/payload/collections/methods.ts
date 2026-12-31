import type { CollectionBeforeChangeHook, CollectionConfig } from "payload";

import { type CredentialsInputRejection, type SealedCredentialsField, sealedCredentialsField } from "@nexload-sdk/seal/payload";

import { PaymentError } from "../../core/errors.js";
import { PAYMENT_SEAL_PURPOSE } from "../../core/seal.js";
import { connectionTestField } from "./admin-components.js";
import { ADMIN_GROUP, moneyField } from "./fields.js";
import { refusal } from "./refusal.js";
import { CARD_TO_CARD_TYPE, type CollectionContext } from "./shared.js";

export const METHODS_SLUG = "payment-methods";

const ADJUSTMENT_MIN_EXCLUSIVE = -100;
const ADJUSTMENT_MAX = 100;

const INVALID_CREDENTIALS_STATUS = 422;
const MISSING_CREDENTIALS_FA = "برای فعال‌کردن این روش پرداخت، اطلاعات اتصال درگاه را وارد کنید.";

type MethodData = { type?: string; isEnabled?: boolean } | undefined;

export function validateAdjustmentPercent(value: unknown): true | string {
  if (value === null || value === undefined) return true;
  if (typeof value !== "number" || !Number.isFinite(value)) return "Adjustment must be a number.";
  if (!(value > ADJUSTMENT_MIN_EXCLUSIVE && value <= ADJUSTMENT_MAX)) return "Adjustment must be above -100 and at most 100.";

  const hundredths = value * 100;

  if (Math.abs(hundredths - Math.round(hundredths)) > 1e-9) return "Adjustment allows at most two decimals.";

  return true;
}

/** The refusal of a credentials input. It names the fields that are wrong, never their values. */
function rejectCredentials({ reason, discriminator: type, issues = [] }: CredentialsInputRejection): Error {
  const details = reason === "unknown-discriminator" ? { type } : reason === "malformed-seal" ? { type, reason } : { type, issues };
  const error = new PaymentError("INVALID_CREDENTIALS", details);
  const fields = [...new Set(issues.map((issue) => issue.path.join(".")).filter((path) => path !== ""))];

  return refusal(error, INVALID_CREDENTIALS_STATUS, fields.length > 0 ? `${error.messageFa} (${fields.join(", ")})` : error.messageFa);
}

/**
 * Refuses to enable a provider method that would hold no credentials once the write is stored, such as the copy of a
 * method. A customer could choose it, and every start would fail. A method that is enabled already stays editable.
 */
function enableGuard({ methodTypes }: CollectionContext, credentials: SealedCredentialsField): CollectionBeforeChangeHook {
  // Any other type has no credentials, or is refused by the field itself.
  const providerTypes = new Set(methodTypes.map((descriptor) => descriptor.type));

  return ({ data, originalDoc, operation }) => {
    const previous = originalDoc as MethodData;
    const type = (data as MethodData)?.type ?? previous?.type;
    const isEnabled = (data as MethodData)?.isEnabled ?? previous?.isEnabled;
    const enabling = isEnabled === true && (operation === "create" || previous?.isEnabled !== true || type !== previous.type);

    if (enabling && type !== undefined && providerTypes.has(type) && !credentials.willHoldCredentials({ data, operation, originalDoc })) {
      throw refusal(new PaymentError("INVALID_CREDENTIALS", { type, reason: "missing" }), INVALID_CREDENTIALS_STATUS, MISSING_CREDENTIALS_FA);
    }

    return data;
  };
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
    rejectInput: rejectCredentials,
  });
}

/** `validateAdjustmentPercent`, and no surcharge for a provider that forbids one. */
function adjustmentValidator({ methodTypes }: CollectionContext) {
  const withoutSurcharge = new Set(methodTypes.filter((descriptor) => descriptor.forbidsSurcharge === true).map((descriptor) => descriptor.type));

  return (value: unknown, { siblingData }: { siblingData: unknown }): true | string => {
    const type = (siblingData as MethodData)?.type;

    if (typeof value === "number" && value > 0 && type !== undefined && withoutSurcharge.has(type)) {
      return `${type} does not allow a higher price than for cash. Use 0, or a negative percent for a discount.`;
    }

    return validateAdjustmentPercent(value);
  };
}

export function methodsCollection(options: CollectionContext): CollectionConfig {
  const { access } = options;
  const typeOptions = [
    ...options.methodTypes.map((descriptor) => descriptor.type),
    ...(options.cardToCardEnabled ? [CARD_TO_CARD_TYPE] : []),
  ];
  const isCardToCard = (data: Record<string, unknown> | undefined) => data?.type === CARD_TO_CARD_TYPE;
  const credentials = credentialsPart(options);
  const testableTypes = options.connectionTestEnabled ? options.methodTypes.filter(({ capabilities }) => capabilities.testConnection === true).map(({ type }) => type) : [];

  return {
    slug: METHODS_SLUG,
    admin: { group: ADMIN_GROUP, useAsTitle: "title", defaultColumns: ["title", "type", "mode", "isEnabled", "sortOrder"] },
    defaultSort: "sortOrder",
    access: { read: access.admin, create: access.admin, update: access.admin, delete: access.admin },
    ...(credentials ? { hooks: { beforeChange: [enableGuard(options, credentials)] } } : {}),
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
        validate: adjustmentValidator(options),
        admin: { step: 0.01, description: "Percent added to (or, negative, taken off) the invoice amount. -100 < x <= 100." },
      },
      moneyField("minAmount"),
      moneyField("maxAmount"),
      { name: "mode", type: "select", required: true, defaultValue: "sandbox", options: ["sandbox", "live"] },
      ...(credentials?.fields ?? []),
      ...(testableTypes.length > 0 ? [connectionTestField(testableTypes)] : []),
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
