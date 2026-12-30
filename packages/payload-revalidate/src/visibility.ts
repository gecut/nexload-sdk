export type MainReader = () => Promise<Record<string, unknown> | null>;
/** Gives the newest published versions, at most `needed`: 1 for an unpublish, 2 for a publish. */
export type PublishedVersionsReader = (
  needed: 1 | 2,
) => Promise<Record<string, unknown>[]>;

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
  readPublishedVersions: PublishedVersionsReader;
}): Promise<D[]> {
  const { operation, doc, isPublic, readMain, readPublishedVersions } = input;

  if (operation === "delete") {
    return isPublic(doc) ? [doc] : [];
  }

  const previousDoc = normalizePreviousDoc(input.previousDoc);

  if (typeof doc._status !== "string") {
    const snapshots: D[] = [];

    if (isPublic(doc)) {
      snapshots.push(doc);
    }

    if (previousDoc && isPublic(previousDoc)) {
      snapshots.push(previousDoc);
    }

    return snapshots;
  }

  if (doc._status === "draft") {
    if (!previousDoc) {
      return [];
    }

    const main = await readMain();

    if (main?._status === "published") {
      return [];
    }

    let prevPublic: D | undefined;

    if (previousDoc._status === "published") {
      prevPublic = previousDoc;
    } else {
      const versions = await readPublishedVersions(1);
      prevPublic = versions[0] as D | undefined;
    }

    return prevPublic && isPublic(prevPublic) ? [prevPublic] : [];
  }

  const snapshots: D[] = [];

  if (isPublic(doc)) {
    snapshots.push(doc);
  }

  if (previousDoc) {
    if (isPublic(previousDoc)) {
      snapshots.push(previousDoc);
    } else if (previousDoc._status === "draft") {
      const versions = await readPublishedVersions(2);
      const prevPublic = versions[1] as D | undefined;

      if (prevPublic && isPublic(prevPublic)) {
        snapshots.push(prevPublic);
      }
    }
  }

  return snapshots;
}
