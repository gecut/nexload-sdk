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

/**
 * True when the ID belongs to a started transaction. An adapter without transactions leaves a promise of `null` on the
 * request, and a start that failed leaves a rejected one.
 */
export async function isTransaction(
  id: PayloadRequest["transactionID"],
): Promise<boolean> {
  try {
    return Boolean(await id);
  } catch {
    return false;
  }
}

/** The `slug` values of a document as the database has them: a localized one is an object by locale. */
export type StoredSlugs = {
  /** Before the write, of the public document. */
  previous: unknown;
  /** After the write. */
  current: unknown;
};

export type Lookups = {
  readMain: MainReader;
  readPublishedVersions: PublishedVersionsReader;
  /** Is there when the write can change the slug of another locale than the one of the request. */
  readSlugs?: () => Promise<StoredSlugs>;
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
 *
 * The count only decides about the warning. So its failure is a warning too, except in a transaction, which has failed
 * with it.
 */
async function warnWhenPruned(input: {
  req: PayloadRequest;
  found: number;
  needed: number;
  max: number | undefined;
  count: () => Promise<{ totalDocs: number }>;
  meta: BatchMeta;
  log: Logger;
}): Promise<void> {
  const { req, found, needed, max, count, meta, log } = input;

  if (found >= needed || !max) {
    return;
  }

  // A failed count can clear it.
  const { transactionID } = req;
  let stored: number;

  try {
    stored = (await count()).totalDocs;
  } catch (err) {
    if (await isTransaction(transactionID)) {
      throw new LookupError(err);
    }

    log.warn(
      { event: "revalidate.version.uncounted", ...meta, err },
      "The stored versions could not be counted, so a missing published version is not reported",
    );

    return;
  }

  if (stored >= max) {
    log.warn(
      { event: "revalidate.version.pruned", ...meta },
      "No older published version is stored. If the document was public under other values, its old pages keep their cache",
    );
  }
}

/**
 * True when the write can change the slug of another locale than the one of the request. A publish over
 * a draft and the restore of a version write all locales. Every other write changes the locale of the
 * request only, and with `locale: "all"` the hook gets all of them.
 *
 * Payload leaves the flag of a restore in the context, so an ordinary save by a hook of that restore has it too. Only
 * the restore itself gets a previous slug with all locales.
 */
function canRenameOtherLocale(input: {
  req: PayloadRequest;
  collection: SanitizedCollectionConfig;
  isOverDraft: boolean;
  previousSlug: unknown;
}): boolean {
  const { req, collection, isOverDraft, previousSlug } = input;
  const isRestore =
    req.context.isRestoringVersion === true &&
    typeof previousSlug === "object" &&
    previousSlug !== null;

  return (
    Boolean(req.payload.config.localization) &&
    req.locale !== "all" &&
    (isOverDraft || isRestore) &&
    collection.flattenedFields.some(
      (field) =>
        field.name === "slug" && "localized" in field && field.localized,
    )
  );
}

export function collectionLookups(input: {
  req: PayloadRequest;
  collection: SanitizedCollectionConfig;
  id: string | number;
  /** The document before the write was a draft. */
  isOverDraft: boolean;
  /** As Payload gives it: after a restore it has the slugs of all locales. */
  previousSlug: unknown;
  log: Logger;
}): Lookups {
  const { req, collection, id, isOverDraft, previousSlug, log } = input;
  const { slug } = collection;

  /** Gives the slugs of the published version before the one that this write made. */
  const readPublishedSlugs = async (): Promise<unknown> => {
    const { docs } = await lookup(() =>
      req.payload.db.findVersions<{ slug?: unknown }>({
        collection: slug,
        where: { and: [{ parent: { equals: id } }, IS_PUBLISHED] },
        select: { version: { slug: true } },
        sort: "-updatedAt",
        limit: 2,
        pagination: false,
        locale: req.locale ?? undefined,
        req,
      }),
    );

    return docs[1]?.version.slug;
  };

  return {
    ...(canRenameOtherLocale({
      req,
      collection,
      isOverDraft,
      previousSlug,
    }) && {
      readSlugs: async () => {
        const main = await lookup(() =>
          req.payload.db.findOne<{ id: string | number; slug?: unknown }>({
            collection: slug,
            where: { id: { equals: id } },
            select: { slug: true },
            req,
          }),
        );

        return {
          current: main?.slug,
          previous: isOverDraft ? await readPublishedSlugs() : previousSlug,
        };
      },
    }),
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
      // The collection has a field `_status` of its own. Payload rejects a version lookup for it.
      if (!collection.versions) {
        return [];
      }

      const { docs } = await lookup(() =>
        req.payload.findVersions({
          ...versionOptions(req, needed),
          collection: slug as never,
          where: { and: [{ parent: { equals: id } }, IS_PUBLISHED] },
        }),
      );

      await warnWhenPruned({
        req,
        found: docs.length,
        needed,
        max: collection.versions.maxPerDoc,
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
      // As for a collection.
      if (!global.versions) {
        return [];
      }

      const { docs } = await lookup(() =>
        req.payload.findGlobalVersions({
          ...versionOptions(req, needed),
          slug: slug as never,
          where: IS_PUBLISHED,
        }),
      );

      await warnWhenPruned({
        req,
        found: docs.length,
        needed,
        max: global.versions.max,
        count: () => req.payload.db.countGlobalVersions({ global: slug, req }),
        meta: { global: slug },
        log,
      });

      return docs.map(({ version }) => version as Record<string, unknown>);
    },
  };
}
