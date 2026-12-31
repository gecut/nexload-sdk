import type { CustomComponent, Field } from "payload";

import type { SavedFilter } from "../client/helpers.js";

import { CARD_TO_CARD_TYPE } from "./shared.js";

/** Import path of the admin components; Payload resolves it through the host's import map. */
const CLIENT_ENTRY = "@nexload-sdk/payment/payload/client";

const componentPath = (name: string) => `${CLIENT_ENTRY}#${name}`;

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

/** Test connection, on a method whose type can check its credentials (`POST /test-connection`). */
export const connectionTestField = (types: readonly string[]): Field =>
  actionField("connectionTest", "ConnectionTestAction", (data) => typeof data?.type === "string" && types.includes(data.type));

/** Preset list filters shown above a collection's list table. */
export function savedFiltersComponent(filters: SavedFilter[]): CustomComponent {
  return { path: componentPath("SavedFilters"), clientProps: { filters } };
}
