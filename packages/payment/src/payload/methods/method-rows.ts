import type { PayloadRequest } from "payload";

import { METHODS_SLUG } from "../collections/methods.js";

/** The method columns API needs to call a provider. */
export type MethodCredentialsRow = { mode: "sandbox" | "live"; sealedCredentials: string | null };

/**
 * Reads mode and the sealed credentials blob of several methods in one query, straight from the
 * database adapter: normal reads strip the blob. Keyed by method id as a string; deleted methods
 * are missing from the map.
 */
export async function readMethodRows(req: PayloadRequest, ids: readonly (string | number)[]): Promise<Map<string, MethodCredentialsRow>> {
  const rows = new Map<string, MethodCredentialsRow>();
  const unique = [...new Set(ids.map(String))];

  if (unique.length === 0) return rows;

  const raw = (await req.payload.db.find({
    collection: METHODS_SLUG as never,
    where: { id: { in: unique } },
    pagination: false,
    req,
  })) as { docs: { id: string | number; mode: "sandbox" | "live"; sealedCredentials?: string | null }[] };

  for (const doc of raw.docs) rows.set(String(doc.id), { mode: doc.mode, sealedCredentials: doc.sealedCredentials ?? null });

  return rows;
}
