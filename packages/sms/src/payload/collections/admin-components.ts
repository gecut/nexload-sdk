import type { CustomComponent, Field } from "payload";

import type { SavedFilter } from "../client/helpers.js";

/** Import path of the admin components; Payload resolves it through the host's import map. */
const CLIENT_ENTRY = "@nexload-sdk/sms/payload/client";

const componentPath = (name: string) => `${CLIENT_ENTRY}#${name}`;

type Data = Record<string, unknown> | undefined;

/** A `ui` field rendering an admin action; `condition` decides when it shows. */
function actionField(name: string, component: string, condition: (data: Data) => boolean): Field {
  return { name, type: "ui", admin: { condition: (data) => condition(data), components: { Field: componentPath(component) } } };
}

/** Retry, on a failed message that is not sensitive (`POST /:id/retry`). */
export const messageRetryActionField = (): Field =>
  actionField("retryAction", "MessageRetryAction", (data) => data?.status === "failed" && data.sensitive !== true);

/** Preset list filters shown above a collection's list table. */
export function savedFiltersComponent(filters: SavedFilter[]): CustomComponent {
  return { path: componentPath("SavedFilters"), clientProps: { filters } };
}
