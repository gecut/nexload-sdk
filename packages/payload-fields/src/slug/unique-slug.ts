import type { CollectionSlug, PayloadRequest } from "payload";

/** The slug itself, then the numbers 2 to 50. */
const CANDIDATES = 50;

type SlugLookup = {
  base: string
  storedSlug: unknown
  operation?: string
  /** `_status` of the document before the save. A document without drafts, or older than its drafts, has none. */
  storedStatus: unknown
  nextStatus: unknown
  /** The client asked for a draft save of this document, which writes a version and leaves the row of the document as it is. */
  draftRequested: boolean
};

/**
 * Whether another document could hold the slug. The row of a published document holds its slug already. The slug of a
 * draft is only in the versions, so another document may have taken it since: it is looked up on every save that writes
 * the row, also when that save makes a published document a draft again.
 */
export function needsSlugLookup ({ base, storedSlug, operation, storedStatus, nextStatus, draftRequested }: SlugLookup): boolean {
  if (operation !== "update" || base !== storedSlug) return true;
  if ((storedStatus ?? "published") === "published") return false;

  return nextStatus !== "draft" || !draftRequested;
}

type FreeSlugArgs = { base: string, name: string, collection: string, id?: string | number | null, req: PayloadRequest };

/** The slug, or the slug with the first free number, or with a random suffix. One query, which also sees the trash. */
export async function findFreeSlug ({ base, name, collection, id, req }: FreeSlugArgs): Promise<string> {
  const candidates = Array.from({ length: CANDIDATES }, (_, index) => index === 0 ? base : `${base}-${index + 1}`);
  const hasId = id !== undefined && id !== null;
  const { docs } = await req.payload.find({
    collection: collection as CollectionSlug,
    where: { and: [{ [name]: { in: candidates } }, ...(hasId ? [{ id: { not_equals: id } }] : [])] },
    select: { [name]: true },
    limit: CANDIDATES,
    pagination: false,
    depth: 0,
    trash: true,
    locale: req.locale ?? undefined,
    // Payload writes this option into the request, so it gets the value that is there.
    fallbackLocale: req.fallbackLocale,
    overrideAccess: true,
    showHiddenFields: true,
    req,
  });
  const taken = new Set(docs.map((doc) => (doc as unknown as Record<string, unknown>)[name]));
  // A read hook can change the slug that is shown. Then nobody can tell which candidate is taken.
  const isReadable = [...taken].every((slug) => typeof slug === "string" && candidates.includes(slug));

  return (isReadable ? candidates.find((candidate) => !taken.has(candidate)) : undefined)
    ?? `${base}-${crypto.randomUUID().slice(0, 8)}`;
}
