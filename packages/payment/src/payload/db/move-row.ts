import type { PayloadRequest, Where } from "payload";

import { endLease, transition, withTransaction } from "@nexload-sdk/payload-db";

type Doc = Record<string, unknown>;

/** The collection hooks that an update of a document through Payload runs and a database update does not. */
const UPDATE_HOOKS = ["beforeOperation", "beforeValidate", "beforeChange", "afterChange", "afterOperation"] as const;

function hasUpdateHooks(req: PayloadRequest, collection: string): boolean {
  const config = req.payload.collections[collection]?.config;

  return UPDATE_HOOKS.some((name) => (config?.hooks[name].length ?? 0) > 0);
}

/**
 * Changes the row with this `id` when it meets every condition, as one update of the columns in `data`. Rows of other
 * tables (the items of an invoice) are neither written nor returned. Returns null when the row does not match.
 *
 * The engine's own collections have no hooks, except the attempts for their derived keys, but a host can add some. Then
 * `withHooks` makes the change through Payload, in a transaction. Without adapter transactions the one update stays and the hooks do not run: Payload writes the whole
 * row after a claim, so a payment that is recorded between the two would be taken back.
 */
export async function changeRow<TDoc = Doc>(
  req: PayloadRequest,
  collection: string,
  id: string | number,
  conditions: readonly Where[],
  data: Doc,
  withHooks: () => Promise<TDoc | null>,
): Promise<TDoc | null> {
  const write = async (): Promise<TDoc | null> => {
    const doc: unknown = await req.payload.db.updateOne({
      collection: collection as never,
      where: { and: [{ id: { equals: id } }, ...conditions] },
      data,
      req,
      options: { atomic: true },
    });

    return doc as TDoc | null;
  };

  if (!hasUpdateHooks(req, collection)) return write();

  // Without adapter transactions, Payload leaves a promise of null here.
  return withTransaction(req, async () => ((await req.transactionID) ? withHooks() : write()));
}

/**
 * Moves a row from one of the statuses `from` to `data.status` with the rest of `data`, as `changeRow` does. Returns the
 * row without its array rows, or null when another request moved it first.
 */
export function moveRow<S extends string, TDoc = Doc>(
  req: PayloadRequest,
  collection: string,
  id: string | number,
  from: S | readonly S[],
  data: { status: S } & Doc,
): Promise<TDoc | null> {
  const statuses = typeof from === "string" ? [from] : [...from];

  return changeRow(req, collection, id, [{ status: { in: statuses } }], data, () => transition<S, TDoc>(req, collection, id, from, data));
}

/** Ends the lease that began at `claimedAt`: `moveRow` from `claimed`, as long as the row is still claimed under it. */
export function endRowLease<S extends string, TDoc = Doc>(
  req: PayloadRequest,
  collection: string,
  id: string | number,
  claimedAt: string,
  data: { status: S } & Doc,
): Promise<TDoc | null> {
  const held: Where[] = [{ status: { equals: "claimed" } }, { claimedAt: { equals: claimedAt } }];

  return changeRow(req, collection, id, held, data, () => endLease<S, TDoc>(req, collection, id, claimedAt, data));
}
