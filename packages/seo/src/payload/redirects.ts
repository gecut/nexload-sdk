import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { toRedirectKey } from "../url.js";
import { AUTOMATIC_REDIRECT_FIELD } from "./options.js";

export type WriteRedirectParams = {
  req: PayloadRequest;
  collection: string;
  doc: { id: string | number };
  previousPath: string;
  nextPath: string;
  /** The value of `type`, if the redirects collection requires one. */
  redirectType?: string;
  logger: Logger;
};

type RedirectRow = {
  id: string | number;
  to?: {
    type?: string | null;
    reference?: { relationTo: string; value?: string | number | null } | null;
  } | null;
} & Record<string, unknown>;

type RowDecision =
  | { action: "keep"; reason?: "other-document" }
  | { action: "replace"; reason: "target-missing" | "path-reused" };

/** Asks the database, so that a document in the trash still counts. */
async function documentExists(
  req: PayloadRequest,
  collection: string,
  id: string | number,
): Promise<boolean> {
  if (!req.payload.collections[collection]) {
    return false;
  }

  const { totalDocs } = await req.payload.db.count({
    collection,
    where: { id: { equals: id } },
    req,
  });

  return totalDocs > 0;
}

/** Decides what happens to the row that already redirects from the old path of this document. */
async function decideRow(
  req: PayloadRequest,
  row: RedirectRow,
  target: { collection: string; id: string | number },
): Promise<RowDecision> {
  if (row.to?.type !== "reference") {
    return { action: "keep" };
  }

  const { relationTo, value } = row.to.reference ?? {};

  if (relationTo === target.collection && String(value) === String(target.id)) {
    return { action: "keep" };
  }

  if (
    relationTo === undefined ||
    value === undefined ||
    value === null ||
    !(await documentExists(req, relationTo, value))
  ) {
    return { action: "replace", reason: "target-missing" };
  }

  return row[AUTOMATIC_REDIRECT_FIELD] === true
    ? { action: "replace", reason: "path-reused" }
    : { action: "keep", reason: "other-document" };
}

/**
 * Write a one-hop reference redirect when the path of a published document changes. A row that already redirects from
 * the old path stays, unless its target is gone or the plugin wrote it for another document.
 */
export async function writeRedirect({
  req,
  collection,
  doc,
  previousPath,
  nextPath,
  redirectType,
  logger,
}: WriteRedirectParams): Promise<void> {
  const from = toRedirectKey(previousPath);
  const nextKey = toRedirectKey(nextPath);

  if (from === nextKey) {
    return;
  }

  const existing = await req.payload.find({
    collection: "redirects",
    where: {
      from: {
        equals: from,
      },
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
    req,
  });

  const fields = { from, collection, id: String(doc.id) };
  const row = existing.docs[0] as RedirectRow | undefined;
  const decision = row && (await decideRow(req, row, { collection, id: doc.id }));

  if (decision?.action === "keep") {
    if (decision.reason) {
      logger.warn(
        { event: "seo.redirect.preserved", ...fields, reason: decision.reason },
        "Manual redirect to another document kept",
      );
    } else {
      logger.info({ event: "seo.redirect.preserved", ...fields }, "Existing redirect kept");
    }

    return;
  }

  // Not an update: the hooks of the collection take every update for a change of somebody else.
  if (row) {
    await req.payload.delete({
      collection: "redirects",
      id: row.id,
      depth: 0,
      overrideAccess: true,
      req,
    });
  }

  await req.payload.create({
    collection: "redirects",
    data: {
      from,
      to: {
        type: "reference",
        reference: {
          relationTo: collection,
          value: doc.id,
        },
      },
      ...(redirectType === undefined ? {} : { type: redirectType }),
      [AUTOMATIC_REDIRECT_FIELD]: true,
    },
    overrideAccess: true,
    req,
  });

  if (decision) {
    logger.info(
      { event: "seo.redirect.replaced", ...fields, reason: decision.reason },
      "Redirect replaced",
    );
  } else {
    logger.info({ event: "seo.redirect.written", ...fields }, "Redirect written");
  }
}
