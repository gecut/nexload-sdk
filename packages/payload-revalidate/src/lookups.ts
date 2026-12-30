import {
  isolateObjectProperty,
  type PayloadRequest,
  type SanitizedCollectionConfig,
  type SanitizedGlobalConfig,
  type Where,
} from "payload";

import type { MainReader, PublishedVersionsReader } from "./visibility.js";

/** A read of the hook itself failed. `cause` is the original error. */
export class LookupError extends Error {
  override name = "LookupError";

  constructor(cause: unknown) {
    super("payload-revalidate: a lookup failed", { cause });
  }
}

export type Lookups = {
  readMain: MainReader;
  readPublishedVersions: PublishedVersionsReader;
};

const MAIN_SELECT = { _status: true, updatedAt: true } as const;
const IS_PUBLISHED: Where = { "version._status": { equals: "published" } };

async function lookup<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (err) {
    throw new LookupError(err);
  }
}

/**
 * Gives a view of the request for a Local API call, which sets the locale, the fallback locale, the context and
 * `query.depth` on the request it gets. The transaction stays shared: a rollback inside the call must reach the caller.
 */
function isolateRequest(req: PayloadRequest): PayloadRequest {
  const isolated = isolateObjectProperty(req, [
    "fallbackLocale",
    "locale",
    "query",
    "context",
  ]);

  isolated.query = { ...req.query };

  return isolated;
}

/**
 * The options that both version lookups share. The Local API is used and not the database adapter, so localized fields
 * are flattened to the locale of the request, like in every other document that a rule gets.
 */
function versionOptions(req: PayloadRequest, needed: number) {
  return {
    // A restored version keeps its old `createdAt`, so only `updatedAt` gives the order in which versions went live.
    sort: "-updatedAt",
    limit: needed,
    pagination: false,
    locale: (req.locale ?? undefined) as never,
    depth: 0,
    overrideAccess: true,
    req: isolateRequest(req),
  };
}

export function collectionLookups(input: {
  req: PayloadRequest;
  collection: SanitizedCollectionConfig;
  id: string | number;
}): Lookups {
  const { req, collection, id } = input;
  const { slug } = collection;

  return {
    readMain: () =>
      lookup(() =>
        req.payload.db.findOne<Record<string, unknown> & { id: string | number }>({
          collection: slug,
          where: { id: { equals: id } },
          select: MAIN_SELECT,
          req,
        }),
      ),
    readPublishedVersions: (needed) =>
      lookup(async () => {
        const { docs } = await req.payload.findVersions({
          ...versionOptions(req, needed),
          collection: slug as never,
          where: { and: [{ parent: { equals: id } }, IS_PUBLISHED] },
        });

        return docs.map(({ version }) => ({
          ...(version as Record<string, unknown>),
          id,
        }));
      }),
  };
}

export function globalLookups(input: {
  req: PayloadRequest;
  global: SanitizedGlobalConfig;
}): Lookups {
  const { req, global } = input;
  const { slug } = global;

  return {
    readMain: () =>
      lookup(() =>
        req.payload.db.findGlobal({ slug, select: MAIN_SELECT, req }),
      ),
    readPublishedVersions: (needed) =>
      lookup(async () => {
        const { docs } = await req.payload.findGlobalVersions({
          ...versionOptions(req, needed),
          slug: slug as never,
          where: IS_PUBLISHED,
        });

        return docs.map(({ version }) => version as Record<string, unknown>);
      }),
  };
}
