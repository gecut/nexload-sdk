import type { CollectionAfterChangeHook, CollectionBeforeChangeHook, CollectionConfig } from "payload";

import { sealedCredentialsField } from "@nexload-sdk/seal/payload";

import { SmsError } from "../../core/errors.js";
import { SMS_SEAL_PURPOSE } from "../../core/seal.js";
import { ADMIN_GROUP, type CollectionContext } from "./shared.js";

export const PROVIDERS_SLUG = "sms-providers";

type ProviderData = { type?: string; isActive?: boolean } | undefined;

/** Refuses to activate a provider whose type some template has no mapping for (spec: activation guard). */
function activationGuard({ templates }: CollectionContext): CollectionBeforeChangeHook {
  return ({ data, originalDoc, operation }) => {
    const previous = originalDoc as ProviderData;
    const type = (data as ProviderData)?.type ?? previous?.type;
    const isActive = (data as ProviderData)?.isActive ?? previous?.isActive;
    const activating = isActive === true && (operation === "create" || previous?.isActive !== true || type !== previous.type);

    if (!activating || type === undefined) return data;

    const unmapped = templates.unmappedFor(type);

    if (unmapped.length > 0) throw new SmsError("PROVIDER_UNMAPPED", { type, templates: unmapped });

    return data;
  };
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
    rejectInput: (rejection) =>
      new SmsError(
        "INVALID_CREDENTIALS",
        rejection.reason === "unknown-discriminator"
          ? { type: rejection.discriminator }
          : rejection.reason === "malformed-seal"
            ? { type: rejection.discriminator, reason: "malformed-seal" }
            : { type: rejection.discriminator, issues: rejection.issues },
      ),
  });

  return {
    slug: PROVIDERS_SLUG,
    admin: { group: ADMIN_GROUP, useAsTitle: "title", defaultColumns: ["title", "type", "isActive", "updatedAt"] },
    access: { read: access.admin, create: access.admin, update: access.admin, delete: access.admin },
    hooks: {
      beforeChange: [credentials.hooks.beforeChange, activationGuard(context)],
      afterChange: [deactivateOthers(context)],
      afterRead: [credentials.hooks.afterRead],
    },
    fields: [
      { name: "type", type: "select", required: true, index: true, options: providerTypes.map((descriptor) => descriptor.type) },
      { name: "title", type: "text", required: true },
      { name: "sender", type: "text", admin: { description: "Line number, when the provider needs one (Kavenegar lookup and Melipayamak shared lines do not)." } },
      { name: "isActive", type: "checkbox", defaultValue: false, index: true, admin: { description: "Exactly one provider is active. Activating this one deactivates the others." } },
      ...credentials.fields,
    ],
  };
}
