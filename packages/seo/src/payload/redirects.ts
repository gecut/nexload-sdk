import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { toRedirectKey } from "../url.js";

export type WriteRedirectParams = {
  req: PayloadRequest;
  collection: string;
  doc: { id: string | number };
  previousPath: string;
  nextPath: string;
  logger: Logger;
};

/** Write a one-hop reference redirect when a published document's path changes, preserving any existing row. */
export async function writeRedirect({
  req,
  collection,
  doc,
  previousPath,
  nextPath,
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

  if (existing.docs.length > 0) {
    logger.info({ event: "seo.redirect.preserved", from }, "Existing redirect kept");

    return;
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
    },
    overrideAccess: true,
    req,
  });

  logger.info(
    { event: "seo.redirect.written", from, collection, id: String(doc.id) },
    "Redirect written",
  );
}
