import type { PayloadRequest } from "payload";

import { transition as transitionRow } from "@nexload-sdk/payload-db";

/**
 * Moves a document from one of the `from` statuses to `data.status` and applies the rest of `data`,
 * as one conditional update. Returns the updated document, or `null` when the status had already
 * moved (another request won the race). Joins the request's transaction or opens its own. Needs a
 * SQL database adapter (`@payloadcms/db-postgres` or `@payloadcms/db-sqlite`).
 *
 * Declared here, not re-exported, so the public types never reference the internal
 * `@nexload-sdk/payload-db` package, which consumers do not install.
 */
export function transition<S extends string, TDoc = Record<string, unknown>>(
  req: PayloadRequest,
  collection: string,
  id: string | number,
  from: S | readonly S[],
  data: { status: S } & Record<string, unknown>,
): Promise<TDoc | null> {
  return transitionRow<S, TDoc>(req, collection, id, from, data);
}
