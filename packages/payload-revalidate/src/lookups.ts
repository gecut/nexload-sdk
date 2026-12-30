import {
  isolateObjectProperty,
  type PayloadRequest,
  type SanitizedCollectionConfig,
  type SanitizedGlobalConfig,
  type Where,
} from "payload";

import type { Logger } from "@nexload-sdk/logger";

import type { BatchMeta } from "./types.js";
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

/**
 * Warns when a published version is missing from a history that is full. Payload deletes the oldest versions, so the
 * one that was live can be gone. It can also be that the document was never public: nothing stored tells which.
 */
async function warnWhenPruned(input: {
  found: number;
  needed: number;
  max: number | undefined;
  count: () => Promise<{ totalDocs: number }>;
  meta: BatchMeta;
  log: Logger;
}): Promise<void> {
  const { found, needed, max, count, meta, log } = input;

  if (found >= needed || !max) {
    return;
  }

  const { totalDocs } = await lookup(count);

  if (totalDocs >= max) {
    log.warn(
      { event: "revalidate.version.pruned", ...meta },
      "No older published version is stored. If the document was public under other values, its old pages keep their cache",
    );
  }
}

export function collectionLookups(input: {
  req: PayloadRequest;
  collection: SanitizedCollectionConfig;
  id: string | number;
  log: Logger;
}): Lookups {
  const { req, collection, id, log } = input;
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
    readPublishedVersions: async (needed) => {
      const { docs } = await lookup(() =>
        req.payload.findVersions({
          ...versionOptions(req, needed),
          collection: slug as never,
          where: { and: [{ parent: { equals: id } }, IS_PUBLISHED] },
        }),
      );

      await warnWhenPruned({
        found: docs.length,
        needed,
        max: collection.versions?.maxPerDoc,
        count: () =>
          req.payload.db.countVersions({
            collection: slug,
            where: { parent: { equals: id } },
            req,
          }),
        meta: { collection: slug, id },
        log,
      });

      return docs.map(({ version }) => ({
        ...(version as Record<string, unknown>),
        id,
      }));
    },
  };
}

export function globalLookups(input: {
  req: PayloadRequest;
  global: SanitizedGlobalConfig;
  log: Logger;
}): Lookups {
  const { req, global, log } = input;
  const { slug } = global;

  return {
    readMain: () =>
      lookup(() =>
        req.payload.db.findGlobal({ slug, select: MAIN_SELECT, req }),
      ),
    readPublishedVersions: async (needed) => {
      const { docs } = await lookup(() =>
        req.payload.findGlobalVersions({
          ...versionOptions(req, needed),
          slug: slug as never,
          where: IS_PUBLISHED,
        }),
      );

      await warnWhenPruned({
        found: docs.length,
        needed,
        max: global.versions?.max,
        count: () => req.payload.db.countGlobalVersions({ global: slug, req }),
        meta: { global: slug },
        log,
      });

      return docs.map(({ version }) => version as Record<string, unknown>);
    },
  };
}
