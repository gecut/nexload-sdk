import type { CollectionAfterReadHook, CollectionBeforeChangeHook, CollectionConfig } from "payload";

import { PaymentError } from "../../core/errors.js";
import { isSealedFor, sealCredentials } from "../../seal/seal.js";
import { credentialsFieldComponent } from "../admin/components.js";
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

function isEmptyInput(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/**
 * Stores `credentialsInput` sealed and drops the input. Two shapes are accepted:
 * - a string: a blob the admin panel already sealed in the browser (`CredentialsField`), so CMS
 *   never sees the plaintext. Only its structure and key id can be checked here; API validates the
 *   opened credentials against the descriptor schema when it uses them.
 * - an object (Local API): validated with the selected type's descriptor schema, then sealed with
 *   the configured public key.
 *
 * An empty input keeps the stored blob unless the type changes, which clears it. Only this hook
 * writes `sealedCredentials` and `hasCredentials`.
 */
function sealCredentialsHook(options: CollectionContext): CollectionBeforeChangeHook {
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

    if (typeof input === "string") {
      // No input in the details: a malformed blob may be plaintext pasted by mistake.
      if (!isSealedFor(input, options.sealPublicKey.keyId)) throw new PaymentError("INVALID_CREDENTIALS", { type, reason: "malformed-seal" });

      data.sealedCredentials = input;
      data.hasCredentials = true;

      return data;
    }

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

export function methodsCollection(options: CollectionContext): CollectionConfig {
  const { access } = options;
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
        // Virtual and stripped after read, so there is never a value to read. No field read access
        // rule: the admin panel does not render a field its user cannot read.
        virtual: true,
        // Inline feedback in the admin form; the beforeChange hook is what refuses the save.
        validate: (value: unknown) =>
          typeof value !== "string" || value === "" || isSealedFor(value, options.sealPublicKey.keyId)
            ? true
            : "Fill in every required credential, or clear them all to keep the stored ones.",
        admin: {
          condition: (data) => !isCardToCard(data),
          description: "Write-only. Sealed in the browser; leave empty to keep the stored credentials.",
          components: { Field: credentialsFieldComponent(options.methodTypes, options.sealPublicKey) },
        },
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
