export type MainReader = () => Promise<Record<string, unknown> | null>;

/**
 * Default public visibility predicate: not trashed and not a draft.
 */
export function defaultIsPublic(doc: Record<string, unknown>): boolean {
  return doc.deletedAt == null && doc._status !== "draft";
}

function normalizePreviousDoc<D extends Record<string, unknown>>(
  previousDoc: D | undefined,
): D | undefined {
  if (!previousDoc || Object.keys(previousDoc).length === 0) {
    return undefined;
  }

  return previousDoc;
}

/**
 * Resolves the public document snapshots affected by a Payload write operation.
 */
export async function resolveSnapshots<D extends Record<string, unknown>>(input: {
  operation: "create" | "update" | "delete";
  doc: D;
  previousDoc: D | undefined;
  isPublic: (doc: D) => boolean;
  readMain: MainReader;
}): Promise<D[]> {
  const { operation, doc, isPublic, readMain } = input;

  if (operation === "delete") {
    return isPublic(doc) ? [doc] : [];
  }

  const previousDoc = normalizePreviousDoc(input.previousDoc);

  if (previousDoc?._status === "published" && doc._status === "draft") {
    const main = await readMain();

    if (main?._status === "published") {
      return [];
    }

    return isPublic(previousDoc) ? [previousDoc] : [];
  }

  const snapshots: D[] = [];

  if (isPublic(doc)) {
    snapshots.push(doc);
  }

  if (previousDoc && isPublic(previousDoc)) {
    snapshots.push(previousDoc);
  }

  return snapshots;
}
