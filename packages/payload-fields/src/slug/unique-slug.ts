import type { CollectionSlug, PayloadRequest } from "payload";

import { holdSlug, type SlugOwner } from "./held-slugs.js";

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

/** The unique index of a slug. A localized slug has one place for each locale in it, which begins with the place without one. */
export const slugPlace = (collection: string, name: string, locale?: string): string => `${collection}.${name}.${locale ?? ""}`;

type FreeSlugArgs = {
  base: string
  name: string
  collection: string
  id?: string | number | null
  /** Who keeps the slug until the document is stored. */
  owner: SlugOwner
  req: PayloadRequest
  /** Only for a localized slug, whose index has a place for each locale. */
  locale?: string
};

/** The request for a query in another locale. Payload writes the locale of a query into its request. */
async function requestIn (locale: string, req: PayloadRequest): Promise<PayloadRequest> {
  // Loaded here, because the factories are also part of browser bundles, where package.json leaves `payload` out.
  const { isolateObjectProperty, } = await import("payload");
  const isolated = isolateObjectProperty(req, ["locale", "fallbackLocale"]);

  isolated.locale = locale;

  return isolated;
}

/**
 * The slug, or the slug with the first free number, or with a random suffix. One query, which also sees the trash. A slug
 * that another save of the same transaction has just taken is not free either. A slug in the row of this document is its
 * own, whoever holds it: a hook can save a new document again before the holds of its create are gone.
 */
export async function findFreeSlug ({ base, name, collection, id, owner, req, locale }: FreeSlugArgs): Promise<string> {
  const candidates = Array.from({ length: CANDIDATES }, (_, index) => index === 0 ? base : `${base}-${index + 1}`);
  const queryReq = locale === undefined || locale === req.locale ? req : await requestIn(locale, req);
  const lookUp = () => req.payload.find({
    collection: collection as CollectionSlug,
    where: { and: [{ [name]: { in: candidates } }] },
    select: { [name]: true },
    limit: CANDIDATES,
    pagination: false,
    depth: 0,
    trash: true,
    locale: queryReq.locale ?? undefined,
    // Payload writes this option into the request, so it gets the value that is there.
    fallbackLocale: queryReq.fallbackLocale,
    overrideAccess: true,
    showHiddenFields: true,
    req: queryReq,
  });

  return holdSlug({ req, owner, place: slugPlace(collection, name, locale), }, lookUp, ({ docs }, isHeld) => {
    const rows = docs as unknown as Record<string, unknown>[];
    const isOwn = (row: Record<string, unknown>) => String(row.id) === String(id);
    const own = rows.find(isOwn)?.[name];
    const taken = new Set(rows.filter((row) => !isOwn(row)).map((row) => row[name]));
    // A read hook can change the slug that is shown. Then nobody can tell which candidate is taken.
    const isReadable = [...taken].every((slug) => typeof slug === "string" && candidates.includes(slug));

    return (isReadable ? candidates.find((candidate) => candidate === own || (!taken.has(candidate) && !isHeld(candidate))) : undefined)
      ?? `${base}-${crypto.randomUUID().slice(0, 8)}`;
  });
}
