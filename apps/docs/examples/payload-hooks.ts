import type { CollectionAfterChangeHook, Payload, PayloadRequest } from "payload";

import {
  afterCommitPlugin,
  auditPlugin,
  flushAfterCommit,
  runAfterCommit,
  transactionValue,
  withTransaction,
} from "@nexload-sdk/payload-hooks";

export const audit = auditPlugin({ collections: ["orders"], globals: ["store-settings"], skipDrafts: true });

export const plugins = [afterCommitPlugin(), audit];

const BATCH = Symbol("tags");

/** Sends the tags of all documents of a transaction in one request, which the save does not wait for. */
export function sendTagsHook(sendTags: (tags: string[]) => Promise<void>): CollectionAfterChangeHook {
  return ({ doc, req }) => {
    const tag = `product:${String((doc as { id: number | string }).id)}`;
    const tags = transactionValue(req, BATCH, () => new Set<string>());

    if (tags) {
      tags.add(tag);
      runAfterCommit(req, BATCH, () => sendTags([...tags]), { background: true });
    } else {
      // No open transaction, so there is nothing to merge with.
      runAfterCommit(req, Symbol("tags"), () => sendTags([tag]), { background: true });
    }
  };
}

export function deleteTogether(req: PayloadRequest, ids: number[]) {
  return withTransaction(req, async () => {
    for (const id of ids) {
      await req.payload.delete({ collection: "orders", id, req });
    }
  });
}

export async function closeScript(payload: Payload) {
  const settled = await flushAfterCommit(payload, { timeoutMs: 5000 });
  await payload.destroy();

  return settled;
}
