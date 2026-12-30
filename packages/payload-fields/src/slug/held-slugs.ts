import type { PayloadRequest } from "payload";

/** Who holds a slug: the id of the document, or for a new one an object of its save. */
export type SlugOwner = unknown;

/** A slug in one unique index. The same slug in another place is free. */
export type PlacedSlug = { place: string, slug: string };

type Holdings = {
  owners: Map<string, SlugOwner>
  /** Slugs whose document is stored. A lookup that began earlier may still not have seen it. */
  stored: Set<string>
  lookups: number
};

/**
 * The slugs that saves of one transaction have chosen and not stored yet. Payload saves the documents of a bulk update
 * at the same time, so one lookup cannot see the choice of another, and on Postgres one refused slug ends the whole
 * transaction. The entry goes away with the transaction. A save that fails keeps its slug until then.
 */
const holdings = new WeakMap<object, Holdings>();

const keyOf = ({ place, slug, }: PlacedSlug): string => JSON.stringify([place, slug]);
const placeOf = (key: string): string => (JSON.parse(key) as [string, string])[0];

/** The transaction. Without one, the headers: every copy that Payload makes of a request shares them. */
async function scopeOf (req: PayloadRequest): Promise<object> {
  const id = await req.transactionID;
  const session: unknown = id === undefined || id === null ? undefined : req.payload.db.sessions?.[id];

  return typeof session === "object" && session !== null ? session : req.headers ?? req;
}

async function holdingsOf (req: PayloadRequest): Promise<Holdings> {
  const scope = await scopeOf(req);
  let held = holdings.get(scope);

  if (!held) {
    held = { owners: new Map(), stored: new Set(), lookups: 0, };
    holdings.set(scope, held);
  }

  return held;
}

/** Runs a lookup and holds the slug that `choose` takes from its result. No other save can come between the two. */
export async function holdSlug<T> (
  { req, place, owner, }: { req: PayloadRequest, place: string, owner: SlugOwner },
  lookUp: () => Promise<T>,
  choose: (found: T, isHeld: (slug: string) => boolean) => string
): Promise<string> {
  const held = await holdingsOf(req);

  held.lookups += 1;
  try {
    const slug = choose(await lookUp(), (candidate) => {
      const key = keyOf({ place, slug: candidate, });

      return held.owners.has(key) && held.owners.get(key) !== owner;
    });

    const key = keyOf({ place, slug, });

    held.owners.set(key, owner);
    held.stored.delete(key);

    return slug;
  } finally {
    held.lookups -= 1;
    forgetStored(held);
  }
}

/**
 * Leaves a new document exactly the slugs of one field that it is about to store, all under one owner. A hook of the
 * collection can have replaced the slug that was chosen, and then that one is free. `index` begins the place of the field
 * in every locale: the document can have another slug field, whose slugs stay held.
 */
export async function keepSlugs (
  { req, index, owner, }: { req: PayloadRequest, index: string, owner: SlugOwner },
  slugs: PlacedSlug[]
): Promise<void> {
  const held = holdings.get(await scopeOf(req));

  if (!held) return;
  for (const [key, holder] of held.owners) if (holder === owner && placeOf(key).startsWith(index)) held.owners.delete(key);
  for (const slug of slugs) {
    held.owners.set(keyOf(slug), owner);
    held.stored.delete(keyOf(slug));
  }
}

/**
 * After the save the database knows the slugs of this document. Those of a new one were chosen before it had an id, so
 * their owner is the one who holds the first of `slugs` that is still held.
 */
export async function releaseSlugs (req: PayloadRequest, id: string, slugs: PlacedSlug[] = []): Promise<void> {
  const held = holdings.get(await scopeOf(req));

  if (!held) return;
  const slug = slugs.find((candidate) => held.owners.has(keyOf(candidate)));
  const creator = slug && held.owners.get(keyOf(slug));

  for (const [key, owner] of held.owners) if (owner === id || (slug && owner === creator)) held.stored.add(key);
  forgetStored(held);
}

function forgetStored ({ owners, stored, lookups, }: Holdings): void {
  if (lookups > 0) return;
  for (const key of stored) owners.delete(key);
  stored.clear();
}
