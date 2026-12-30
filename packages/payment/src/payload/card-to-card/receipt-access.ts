import type { Access, AccessArgs, AccessResult, CollectionConfig, Field, PayloadRequest, Where } from "payload";

import { claimUnset } from "@nexload-sdk/payload-db";

import { PaymentError } from "../../core/errors.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { isStoredId } from "../db/ids.js";

/** Hidden field the plugin adds to the host receipt collection: the invoice owner a receipt was submitted by. */
export const RECEIPT_OWNER_FIELD = "paymentOwner";

export type ReceiptAccessOptions = {
  isAdmin: (req: PayloadRequest) => boolean;
  ownerCollection: string;
};

/** Payload's default rule when a collection sets no `read` access: any signed-in user. */
const defaultRead: Access = ({ req }) => Boolean(req.user);

/** The host's rule as a constraint for unclaimed receipts: `true` allows all, `false` none. */
function hostConstraint(result: AccessResult): Where | undefined | false {
  if (result === true) return undefined;
  if (result === false) return false;

  return result;
}

/**
 * Wraps the host receipt collection (spec 7.3, receipt paragraph). Adds the hidden `paymentOwner`
 * text field (admin read only; text so it needs no foreign key and matches any id type on SQLite and
 * PostgreSQL), set by `submitCardToCard` when it links the receipt. `read` becomes, for anyone but a
 * payment admin, a pure `Where`: receipts claimed by the caller, or unclaimed receipts the host's own
 * rule allows. A claimed receipt is therefore 403 for a single document or file and left out of
 * lists for everyone but its owner and admins. Admins keep the host's rule. No queries run inside
 * access.
 */
export function guardReceiptCollection(collection: CollectionConfig, options: ReceiptAccessOptions): CollectionConfig {
  const hostRead = collection.access?.read ?? defaultRead;
  const ownerField: Field = {
    name: RECEIPT_OWNER_FIELD,
    type: "text",
    index: true,
    access: { read: ({ req }) => options.isAdmin(req), create: () => false, update: () => false },
    admin: { hidden: true, readOnly: true },
  };

  const read: Access = async (args: AccessArgs) => {
    const { req } = args;

    if (options.isAdmin(req)) return hostRead(args);

    const host = hostConstraint(await hostRead(args));
    const unclaimed: Where[] =
      host === false ? [] : [{ and: [{ [RECEIPT_OWNER_FIELD]: { exists: false } }, ...(host === undefined ? [] : [host])] }];
    const own: Where[] =
      req.user && req.user.collection === options.ownerCollection ? [{ [RECEIPT_OWNER_FIELD]: { equals: String(req.user.id) } }] : [];
    const branches = [...own, ...unclaimed];

    if (branches.length === 0) return false;

    return branches.length === 1 ? (branches[0] as Where) : { or: branches };
  };

  return { ...collection, fields: [...collection.fields, ownerField], access: { ...collection.access, read } };
}

/**
 * Claims a receipt for `ownerId` before an attempt links it, on the request's transaction. Refused
 * with `INVALID_TRANSITION` when the receipt does not exist, belongs to another owner, or is already
 * linked to another attempt. The claim is a conditional write, so two owners racing for one unclaimed
 * receipt cannot both win.
 */
export async function claimReceipt(
  req: PayloadRequest,
  collection: string,
  receiptId: string | number,
  ownerId: string,
  attemptId: string,
): Promise<void> {
  const refuse = (reason: string): never => {
    throw new PaymentError("INVALID_TRANSITION", { attemptId, receiptId, reason });
  };
  const read = () =>
    req.payload.findByID({ collection: collection as never, id: receiptId, depth: 0, overrideAccess: true, disableErrors: true, req }) as Promise<
      Record<string, unknown> | null
    >;
  const receipt = isStoredId(req, collection, receiptId) ? await read() : null;

  if (!receipt) refuse("receipt-not-found");

  const linked = await req.payload.find({
    collection: ATTEMPTS_SLUG as never,
    where: { and: [{ receipt: { equals: receiptId } }, { id: { not_equals: attemptId } }] },
    limit: 1,
    pagination: false,
    depth: 0,
    overrideAccess: true,
    req,
  });

  if (linked.docs.length > 0) refuse("receipt-already-linked");
  if (await claimUnset(req, collection, receiptId, RECEIPT_OWNER_FIELD, ownerId)) return;

  // Already claimed: fine only when it is this owner's.
  if ((await read())?.[RECEIPT_OWNER_FIELD] !== ownerId) refuse("receipt-not-owned");
}
