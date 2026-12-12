import type { CustomComponent, Field } from "payload";

import { z } from "zod";

import type { AdapterDescriptor } from "../../adapter/types.js";
import type { CredentialsJsonSchema, SavedFilter } from "../client/helpers.js";

import { CARD_TO_CARD_TYPE } from "./shared.js";

/** Import path of the admin components; Payload resolves it through the host's import map. */
const CLIENT_ENTRY = "@nexload-sdk/payment/payload/client";

const componentPath = (name: string) => `${CLIENT_ENTRY}#${name}`;

/**
 * The descriptor's credentials schema as JSON Schema, which the browser rebuilds with
 * `z.fromJSONSchema` to check the typed credentials before sealing them. A schema JSON Schema
 * cannot express (a date, bigint or custom type) fails the plugin config build: the admin panel
 * could not check it. Refinements are not carried over; API still parses the opened credentials
 * with the real schema.
 */
function credentialsJsonSchema(descriptor: AdapterDescriptor): CredentialsJsonSchema {
  try {
    return z.toJSONSchema(descriptor.credentials, { io: "input" }) as CredentialsJsonSchema;
  } catch (error) {
    throw new TypeError(
      `paymentPlugin: the credentials schema of method type "${descriptor.type}" cannot be represented as JSON Schema, so the admin panel cannot check it: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

/**
 * `CredentialsField` with what it needs to check and seal in the browser: the public key (never
 * the private one) and each method type's credentials JSON Schema.
 */
export function credentialsFieldComponent(
  methodTypes: readonly AdapterDescriptor[],
  sealPublicKey: { keyId: string; publicKey: string },
): { path: string; clientProps: Record<string, unknown> } {
  return {
    path: componentPath("CredentialsField"),
    clientProps: {
      sealPublicKey: { keyId: sealPublicKey.keyId, publicKey: sealPublicKey.publicKey },
      methodTypes: Object.fromEntries(methodTypes.map((descriptor) => [descriptor.type, credentialsJsonSchema(descriptor)])),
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
