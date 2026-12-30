import type { CollectionAfterChangeHook, CollectionBeforeChangeHook, CollectionConfig } from "payload";

import { type CredentialsInputRejection, sealedCredentialsField, type SealedCredentialsField } from "@nexload-sdk/seal/payload";

import { errorDefinitions } from "../../contract/errors.js";
import { SmsError, type SmsErrorCode } from "../../core/errors.js";
import { SMS_SEAL_PURPOSE } from "../../core/seal.js";
import { refusal } from "./refusal.js";
import { ADMIN_GROUP, type CollectionContext } from "./shared.js";

export const PROVIDERS_SLUG = "sms-providers";

type ProviderData = { type?: string; isActive?: boolean } | undefined;

const MISSING_CREDENTIALS_FA = "برای فعال‌کردن این سرویس پیامک، اطلاعات اتصال آن را وارد کنید.";

/** Refuses the write with the message of the code, followed by the names that explain it. */
function refuse(code: SmsErrorCode, details: Record<string, unknown>, names: string[] = []): Error {
  const error = new SmsError(code, details);

  return refusal(error, errorDefinitions[code].status, names.length > 0 ? `${error.messageFa} (${names.join(", ")})` : error.messageFa);
}

/**
 * Refuses to activate a provider that cannot send: a template has no mapping for its type, or it would hold no
 * credentials once the write is stored. Without this, such a provider would take the place of the working one.
 */
function activationGuard({ templates }: CollectionContext, credentials: SealedCredentialsField): CollectionBeforeChangeHook {
  return ({ data, originalDoc, operation }) => {
    const previous = originalDoc as ProviderData;
    const type = (data as ProviderData)?.type ?? previous?.type;
    const isActive = (data as ProviderData)?.isActive ?? previous?.isActive;
    const activating = isActive === true && (operation === "create" || previous?.isActive !== true || type !== previous.type);

    if (!activating || type === undefined) return data;

    const unmapped = templates.unmappedFor(type);

    if (unmapped.length > 0) throw refuse("PROVIDER_UNMAPPED", { type, templates: unmapped }, unmapped);

    if (!credentials.willHoldCredentials({ data, operation, originalDoc })) {
      throw refusal(new SmsError("INVALID_CREDENTIALS", { type, reason: "missing" }), errorDefinitions.INVALID_CREDENTIALS.status, MISSING_CREDENTIALS_FA);
    }

    return data;
  };
}

/** The refusal of a credentials input. It names the fields that are wrong, never their values. */
function rejectCredentials({ reason, discriminator: type, issues = [] }: CredentialsInputRejection): Error {
  if (reason === "unknown-discriminator") return refuse("INVALID_CREDENTIALS", { type });
  if (reason === "malformed-seal") return refuse("INVALID_CREDENTIALS", { type, reason });

  const fields = new Set(issues.map((issue) => issue.path.join(".")).filter((path) => path !== ""));

  return refuse("INVALID_CREDENTIALS", { type, issues }, [...fields]);
}

/** One active provider: activating one deactivates the others on the same request (same transaction). */
function deactivateOthers({ logger }: CollectionContext): CollectionAfterChangeHook {
  return async ({ doc, previousDoc, operation, req }) => {
    if (doc.isActive !== true || (operation === "update" && (previousDoc as ProviderData)?.isActive === true)) return doc;

    await req.payload.update({
      collection: PROVIDERS_SLUG as never,
      where: { and: [{ id: { not_equals: doc.id } }, { isActive: { equals: true } }] },
      data: { isActive: false } as never,
      req,
      overrideAccess: true,
      depth: 0,
    });
    logger.info({ event: "sms.provider.activated", providerId: String(doc.id), provider: doc.type }, "SMS provider activated");

    return doc;
  };
}

export function providersCollection(context: CollectionContext): CollectionConfig {
  const { access, providerTypes } = context;
  const credentials = sealedCredentialsField({
    publicKey: context.sealPublicKey,
    purpose: SMS_SEAL_PURPOSE,
    schemas: Object.fromEntries(providerTypes.map((descriptor) => [descriptor.type, descriptor.credentials])),
    discriminatorField: "type",
    clientComponent: "@nexload-sdk/sms/payload/client#SealedCredentialsField",
    rejectInput: rejectCredentials,
  });

  return {
    slug: PROVIDERS_SLUG,
    // A copy has no credentials, so it is of no use.
    disableDuplicate: true,
    admin: { group: ADMIN_GROUP, useAsTitle: "title", defaultColumns: ["title", "type", "isActive", "updatedAt"] },
    access: { read: access.admin, create: access.admin, update: access.admin, delete: access.admin },
    hooks: {
      beforeChange: [activationGuard(context, credentials)],
      afterChange: [deactivateOthers(context)],
    },
    fields: [
      { name: "type", type: "select", required: true, index: true, options: providerTypes.map((descriptor) => descriptor.type) },
      { name: "title", type: "text", required: true },
      { name: "sender", type: "text", admin: { description: "Line number, when the provider needs one (Kavenegar lookup and Melipayamak shared lines do not)." } },
      {
        name: "isActive",
        type: "checkbox",
        defaultValue: false,
        index: true,
        // For a host that allows copies again: a copy starts inactive.
        hooks: { beforeDuplicate: [() => false] },
        admin: { description: "Exactly one provider is active. Activating this one deactivates the others." },
      },
      ...credentials.fields,
    ],
  };
}
