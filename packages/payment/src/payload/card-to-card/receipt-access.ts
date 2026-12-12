import type { Access, AccessArgs, AccessResult, CollectionConfig, PayloadRequest, Where } from "payload";

import { ATTEMPTS_SLUG } from "../collections/attempts.js";

export type ReceiptAccessOptions = {
  isAdmin: (req: PayloadRequest) => boolean;
  ownerCollection: string;
};

/** Payload's default rule when a collection sets no `read` access: any signed-in user. */
const defaultRead: Access = ({ req }) => Boolean(req.user);

type Link = { receipt?: unknown };

function idOf(value: unknown): string | undefined {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value !== null && typeof value === "object" && "id" in value) return String((value as { id: string | number }).id);

  return undefined;
}

function ownerIdOf(req: PayloadRequest, ownerCollection: string): string | number | undefined {
  return req.user && req.user.collection === ownerCollection ? req.user.id : undefined;
}

/** Receipt ids referenced by attempts matching `where`. */
async function linkedReceipts(req: PayloadRequest, where: Where): Promise<string[]> {
  const found = await req.payload.find({
    collection: ATTEMPTS_SLUG as never,
    where: { and: [{ receipt: { exists: true } }, where] },
    limit: 0,
    pagination: false,
    depth: 0,
    overrideAccess: true,
    req,
  });

  return [...new Set((found.docs as Link[]).flatMap((doc) => idOf(doc.receipt) ?? []))];
}

/** The receipt a static-file request names, matching the original file or any image size. */
async function receiptIdByFilename(req: PayloadRequest, collection: CollectionConfig, filename: string): Promise<string | undefined> {
  const sizes = typeof collection.upload === "object" ? (collection.upload.imageSizes ?? []) : [];
  const found = await req.payload.find({
    collection: collection.slug as never,
    where: { or: [{ filename: { equals: filename } }, ...sizes.map(({ name }) => ({ [`sizes.${name}.filename`]: { equals: filename } }))] },
    limit: 1,
    pagination: false,
    depth: 0,
    overrideAccess: true,
    req,
  });

  return idOf(found.docs[0]);
}

function anyOf(branches: AccessResult[]): AccessResult {
  if (branches.includes(true)) return true;

  const wheres = branches.filter((branch): branch is Where => typeof branch === "object");

  if (wheres.length === 0) return false;

  return wheres.length === 1 ? (wheres[0] as Where) : { or: wheres };
}

/**
 * Wraps the host receipt collection's `read` access (spec 7.3, receipt paragraph). A receipt linked
 * to a card-to-card attempt is readable only by that attempt's invoice owner and payment admins;
 * others get 403 on a single document or file, and lists leave it out. Receipts no attempt links to
 * keep the host's own rule (Payload's default when the host set none).
 */
export function guardReceiptCollection(collection: CollectionConfig, options: ReceiptAccessOptions): CollectionConfig {
  const hostRead = collection.access?.read ?? defaultRead;

  const read: Access = async (args: AccessArgs) => {
    const { req } = args;
    const filename = args.isReadingStaticFile ? (args.data as { filename?: unknown } | undefined)?.filename : undefined;
    const receiptId =
      args.id === undefined ? (typeof filename === "string" ? await receiptIdByFilename(req, collection, filename) : undefined) : String(args.id);
    const isAdmin = options.isAdmin(req);
    const ownerId = ownerIdOf(req, options.ownerCollection);

    if (receiptId !== undefined) {
      if ((await linkedReceipts(req, { receipt: { equals: receiptId } })).length === 0) return hostRead(args);
      if (isAdmin) return true;
      if (ownerId === undefined) return false;

      return (await linkedReceipts(req, { and: [{ receipt: { equals: receiptId } }, { "invoice.owner": { equals: ownerId } }] })).length > 0;
    }

    // A list: the host's rule minus receipts the caller may not see, plus the linked ones they may.
    const base = await hostRead(args);
    const all = await linkedReceipts(req, {});
    const own = isAdmin ? all : ownerId === undefined ? [] : await linkedReceipts(req, { "invoice.owner": { equals: ownerId } });
    const hidden = all.filter((id) => !own.includes(id));
    const visibleBase: AccessResult =
      base === false || hidden.length === 0 ? base : { and: [...(base === true ? [] : [base]), { id: { not_in: hidden } }] };

    return anyOf([visibleBase, ...(own.length > 0 ? [{ id: { in: own } }] : [])]);
  };

  return { ...collection, access: { ...collection.access, read } };
}
