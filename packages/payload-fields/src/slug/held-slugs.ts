import type { PayloadRequest } from "payload";

/** Who holds a slug: the id of the document, or for a new one the data of its save. */
export type SlugOwner = unknown;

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

/**
 * Runs a lookup and holds the slug that `choose` takes from its result. `place` names the unique index, so the same slug
 * in another place is free. No other save can come between the choice and the hold.
 */
export async function holdSlug<T> (
  { req, place, owner, }: { req: PayloadRequest, place: string, owner: SlugOwner },
  lookUp: () => Promise<T>,
  choose: (found: T, isHeld: (slug: string) => boolean) => string
): Promise<string> {
  const held = await holdingsOf(req);
  const keyOf = (slug: string) => JSON.stringify([place, slug]);

  held.lookups += 1;
  try {
    const slug = choose(await lookUp(), (candidate) => {
      const key = keyOf(candidate);

      return held.owners.has(key) && held.owners.get(key) !== owner;
    });

    held.owners.set(keyOf(slug), owner);
    held.stored.delete(keyOf(slug));

    return slug;
  } finally {
    held.lookups -= 1;
    forgetStored(held);
  }
}

/** After the save the database knows the slugs of these owners. */
export async function releaseSlugs (req: PayloadRequest, owners: SlugOwner[]): Promise<void> {
  const held = holdings.get(await scopeOf(req));

  if (!held) return;
  for (const [key, owner] of held.owners) if (owners.includes(owner)) held.stored.add(key);
  forgetStored(held);
}

function forgetStored ({ owners, stored, lookups, }: Holdings): void {
  if (lookups > 0) return;
  for (const key of stored) owners.delete(key);
  stored.clear();
}
