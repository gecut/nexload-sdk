import type { CustomComponent, Field } from "payload";

import type { AdapterDescriptor } from "../../adapter/types.js";
import type { CredentialInputField, SavedFilter } from "../client/helpers.js";

import { CARD_TO_CARD_TYPE } from "../collections/shared.js";

/** Import path of the admin components; Payload resolves it through the host's import map. */
const CLIENT_ENTRY = "@nexload-sdk/payment/payload/client";

const componentPath = (name: string) => `${CLIENT_ENTRY}#${name}`;

/** The descriptor's top-level credential keys and whether each is required, for the browser form. */
function credentialInputs(descriptor: AdapterDescriptor): CredentialInputField[] {
  return Object.entries(descriptor.credentials.shape).map(([name, schema]) => ({
    name,
    required: !(schema as { safeParse: (value: unknown) => { success: boolean } }).safeParse(undefined).success,
  }));
}

/**
 * `CredentialsField` with what it needs to seal in the browser: the public key (never the private
 * one) and each method type's credential keys. The zod schemas themselves cannot cross to the client.
 */
export function credentialsFieldComponent(
  methodTypes: readonly AdapterDescriptor[],
  sealPublicKey: { keyId: string; publicKey: string },
): { path: string; clientProps: Record<string, unknown> } {
  return {
    path: componentPath("CredentialsField"),
    clientProps: {
      sealPublicKey: { keyId: sealPublicKey.keyId, publicKey: sealPublicKey.publicKey },
      methodTypes: Object.fromEntries(methodTypes.map((descriptor) => [descriptor.type, credentialInputs(descriptor)])),
    },
  };
}

type Data = Record<string, unknown> | undefined;

/** A `ui` field rendering an admin action; `condition` decides when it shows. */
function actionField(name: string, component: string, condition: (data: Data) => boolean): Field {
  return { name, type: "ui", admin: { condition: (data) => condition(data), components: { Field: componentPath(component) } } };
}

/** Approve and reject, on a card-to-card attempt waiting for review (`POST /:id/approve`, `/:id/reject`). */
export const cardReviewActionsField = (): Field =>
  actionField("reviewActions", "CardReviewActions", (data) => {
    const snapshot = data?.methodSnapshot as { type?: unknown } | undefined;

    return data?.status === "awaiting-review" && snapshot?.type === CARD_TO_CARD_TYPE;
  });

/** Refund, on a paid or partially refunded invoice (`POST /:id/refund`). */
export const refundActionField = (): Field =>
  actionField("refundAction", "RefundAction", (data) => data?.status === "paid" || data?.status === "partially-refunded");

/** Retry, on a task that failed for good (`POST /:id/retry`). */
export const taskRetryActionField = (): Field => actionField("retryAction", "TaskRetryAction", (data) => data?.status === "failed");

/** Preset list filters shown above a collection's list table. */
export function savedFiltersComponent(filters: SavedFilter[]): CustomComponent {
  return { path: componentPath("SavedFilters"), clientProps: { filters } };
}
