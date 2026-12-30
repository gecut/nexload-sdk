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

function toTime(value: unknown): number {
  return value == null ? Number.NaN : new Date(value as Date | string).getTime();
}

/**
 * True when a write with the status "draft" did not hide a public document: the main row is still
 * published, it does not exist, or it is older than the document. A draft save writes only a version,
 * so the main row keeps its older time, and an unpublish writes one time to both. Without both times
 * the write counts as an unpublish.
 */
function isDraftSave(input: {
  doc: Record<string, unknown>;
  previousDoc: Record<string, unknown>;
  main: Record<string, unknown> | null;
}): boolean {
  const { doc, previousDoc, main } = input;

  if (main?._status === "published") {
    return true;
  }

  // For a global that was never published the database gives an empty object.
  if (previousDoc._status === "draft" && Object.keys(main ?? {}).length === 0) {
    return true;
  }

  return toTime(main?.updatedAt) < toTime(doc.updatedAt);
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

    if (isDraftSave({ doc, previousDoc, main })) {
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

  // A draft was never public, whatever `isPublic` says about its other fields.
  const prevPublic =
    previousDoc?._status === "draft"
      ? ((await readPublishedVersions(2))[1] as D | undefined)
      : previousDoc;

  if (prevPublic && isPublic(prevPublic)) {
    snapshots.push(prevPublic);
  }

  return snapshots;
}
