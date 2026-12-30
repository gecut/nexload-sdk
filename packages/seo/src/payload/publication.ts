import type {
  CollectionAfterChangeHook,
  CollectionBeforeChangeHook,
  CollectionBeforeOperationHook,
  CollectionConfig,
  Config,
  Where,
} from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { logger } from "@nexload-sdk/logger";

import type { PublicationWriteKind } from "./dates.js";
import type { NexloadSeoCollectionOptions, NexloadSeoOptions } from "./options.js";

import { toRedirectKey } from "../url.js";
import { resolvePublicDates } from "./dates.js";
import { readRedirectType } from "./redirect-rows.js";
import { writeRedirect } from "./redirects.js";

let defaultLogger: Logger | undefined;

function getDefaultLogger(): Logger {
  return (defaultLogger ??= logger.child({ module: "payload-seo" }));
}

export type PublicationHandoff = {
  kind: PublicationWriteKind;
  /** This write may end the publication of a document without `contentUpdatedAt`. Only the stored row can tell. */
  mayLoseLastPublicDate?: boolean;
  previousPublicPath?: string;
  previousContentUpdatedAt?: string | null;
  /** A digest of each freshness field. A refused write leaves its entry behind, so an entry holds no field value. */
  previousFreshness?: Record<string, string>;
};

/** What a write that cannot change the public page needs of the public row. */
const PUBLICATION_COLUMNS = {
  _status: true,
  contentUpdatedAt: true,
  createdAt: true,
  deletedAt: true,
  publishedAt: true,
} as const;

function handoffKey(collectionSlug: string, id: unknown): string {
  return `nexload-seo:${collectionSlug}:${String(id)}`;
}

function restoreDraftKey(collectionSlug: string): string {
  return `nexload-seo:restore-draft:${collectionSlug}`;
}

function pushStack<T>(context: Record<string, unknown>, key: string, value: T): void {
  const existing = context[key];

  if (Array.isArray(existing)) {
    existing.push(value);
  } else {
    context[key] = [value];
  }
}

function popStack<T>(context: Record<string, unknown>, key: string): T | undefined {
  const existing = context[key];

  if (!Array.isArray(existing) || existing.length === 0) {
    return undefined;
  }

  const value = existing.pop() as T | undefined;

  if (existing.length === 0) {
    delete context[key];
  }

  return value;
}

function hasEntry(context: Record<string, unknown>, key: string): boolean {
  return Array.isArray(context[key]);
}

async function digestOf(value: unknown): Promise<string> {
  // `JSON.stringify` has no text for a field without a value.
  const text = (JSON.stringify(value) as string | undefined) ?? "";
  // The package is built for no platform, so this is the global Web Crypto and not `node:crypto`.
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));

  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The digest of each freshness field of a stored row. */
async function digestFreshness(
  row: Record<string, unknown> | null,
  freshness: string[],
): Promise<Record<string, string>> {
  return Object.fromEntries(
    await Promise.all(freshness.map(async (field) => [field, await digestOf(row?.[field])] as const)),
  );
}

function hasDraftsEnabled(collection: CollectionConfig): boolean {
  return typeof collection.versions === "object" && Boolean(collection.versions.drafts);
}

function classifyWrite(params: {
  hasDrafts: boolean;
  operation: "create" | "update";
  isDraftOnly: boolean;
  previousPublic: Record<string, unknown> | null;
}): PublicationWriteKind {
  const { hasDrafts, operation, isDraftOnly, previousPublic } = params;

  if (isDraftOnly) {
    return "draft-only";
  }

  if (!hasDrafts) {
    return operation === "create" ? "publish" : "public-update";
  }

  if (!previousPublic || previousPublic._status !== "published") {
    return "publish";
  }

  return "public-update";
}

/** Reads the row before the write. Only a public write needs all of it, because `path` may read any field. */
async function readPreviousPublicDoc(args: {
  operation: "create" | "update";
  collectionSlug: string;
  originalDoc: Record<string, unknown> | undefined;
  isDraftOnly: boolean;
  req: Parameters<CollectionBeforeChangeHook>[0]["req"];
}): Promise<Record<string, unknown> | null> {
  const { operation, collectionSlug, originalDoc, isDraftOnly, req } = args;

  if (operation !== "update") {
    return null;
  }

  const id = originalDoc?.id;

  if (id === undefined || id === null) {
    return null;
  }

  const doc = await req.payload.db.findOne({
    collection: collectionSlug,
    where: { id: { equals: id as string | number } },
    ...(isDraftOnly ? { select: PUBLICATION_COLUMNS } : {}),
    req,
  });

  return (doc as Record<string, unknown> | null | undefined) ?? null;
}

// Known limitation: Payload 3.97's `restoreVersionLocal` (`payload.restoreVersion`) drops `options.draft`,
// so Local API `restoreVersion({ draft: true })` executes with `draft = false` and publishes the document.
// `restoreVersionOperation` (used by the REST endpoint `?draft=true`) forwards `args.draft` to `beforeOperation`.
function createPublicationBeforeOperation(collectionSlug: string): CollectionBeforeOperationHook {
  return ({ args, context, operation }) => {
    if (operation !== "restoreVersion") {
      return args;
    }

    const isDraft = Boolean((args as { draft?: unknown }).draft);

    pushStack(context, restoreDraftKey(collectionSlug), isDraft);

    return args;
  };
}

function createPublicationBeforeChange(
  collection: CollectionConfig,
  collectionOptions: NexloadSeoCollectionOptions,
  redirectsEnabled: boolean,
): CollectionBeforeChangeHook {
  const hasDrafts = hasDraftsEnabled(collection);
  const hasTrash = Boolean(collection.trash);
  const freshness = collectionOptions.freshness ?? [];

  return async ({ context, data, operation, originalDoc, req }) => {
    const incoming = data as Record<string, unknown>;
    const isTrashing = operation === "update" && hasTrash && Boolean(incoming.deletedAt);
    const isRestoringAsDraft =
      Boolean(context.isRestoringVersion) &&
      popStack<boolean>(context, restoreDraftKey(collection.slug)) === true;
    const isDraftOnly =
      isTrashing || isRestoringAsDraft || (hasDrafts && incoming._status !== "published");
    const previousPublic = await readPreviousPublicDoc({
      operation,
      collectionSlug: collection.slug,
      originalDoc: originalDoc as Record<string, unknown> | undefined,
      isDraftOnly,
      req,
    });

    const kind = classifyWrite({ hasDrafts, operation, isDraftOnly, previousPublic });

    const mayMovePublicPath =
      redirectsEnabled &&
      kind === "public-update" &&
      previousPublic !== null &&
      !previousPublic.deletedAt &&
      typeof collectionOptions.path === "function" &&
      toRedirectKey(collectionOptions.path(previousPublic)) !==
        toRedirectKey(collectionOptions.path({ ...previousPublic, ...incoming }));

    // Only a path change writes a redirect row, so only then must the write be transactional.
    if (mayMovePublicPath && !(await req.transactionID)) {
      throw new Error(
        "[nexload-seo] automatic redirects require database transactions; enable them on the database adapter",
      );
    }

    const wasPublic =
      previousPublic !== null && (!hasDrafts || previousPublic._status === "published");

    const dates = resolvePublicDates({
      kind,
      wasPublic,
      stored: previousPublic,
      incoming,
      now: new Date().toISOString(),
    });

    Object.assign(incoming, dates);

    const id = (originalDoc as { id?: unknown } | undefined)?.id;

    if (operation === "update" && id !== undefined && id !== null) {
      const key = handoffKey(collection.slug, id);
      const handoff: PublicationHandoff = { kind };

      if (hasDrafts && kind === "draft-only" && wasPublic && !dates.contentUpdatedAt) {
        handoff.mayLoseLastPublicDate = true;
      }

      if (kind === "public-update") {
        handoff.previousContentUpdatedAt =
          typeof previousPublic?.contentUpdatedAt === "string"
            ? previousPublic.contentUpdatedAt
            : null;

        if (freshness.length > 0) {
          handoff.previousFreshness = await digestFreshness(previousPublic, freshness);
        }
      }

      if (
        redirectsEnabled &&
        kind === "public-update" &&
        previousPublic &&
        !previousPublic.deletedAt &&
        (!hasDrafts || previousPublic._status === "published") &&
        typeof collectionOptions.path === "function"
      ) {
        handoff.previousPublicPath = collectionOptions.path(
          previousPublic as { slug?: string | null } & Record<string, unknown>,
        );
      }

      // `afterChange` does nothing without an entry. A nested write still needs its own if the outer write has one:
      // without it, the nested write would take the entry of the outer write.
      if (
        kind === "public-update" ||
        handoff.mayLoseLastPublicDate === true ||
        hasEntry(context, key)
      ) {
        pushStack(context, key, handoff);
      }
    }

    return incoming;
  };
}

async function findVersionToStamp(params: {
  collectionSlug: string;
  hasDrafts: boolean;
  id: string | number;
  updatedAt: unknown;
  req: Parameters<CollectionAfterChangeHook>[0]["req"];
}) {
  const { collectionSlug, hasDrafts, id, updatedAt, req } = params;
  const baseWhere: Where = hasDrafts
    ? {
        parent: { equals: id },
        "version._status": { equals: "published" },
      }
    : {
        parent: { equals: id },
      };

  if (updatedAt !== undefined && updatedAt !== null) {
    const exact = await req.payload.db.findVersions({
      collection: collectionSlug,
      where: {
        ...baseWhere,
        "version.updatedAt": { equals: updatedAt },
      },
      sort: "-updatedAt",
      limit: 1,
      req,
    });

    if (exact.docs[0]) {
      return exact.docs[0];
    }
  }

  const fallback = await req.payload.db.findVersions({
    collection: collectionSlug,
    where: baseWhere,
    sort: "-updatedAt",
    limit: 1,
    req,
  });

  return fallback.docs[0];
}

/**
 * Gives a document that has just left publication its `publishedAt` as `contentUpdatedAt`, if it has none. The next
 * publish then sees that the document was public before, and sets the current time. A draft saved over a public
 * document leaves the row public, so it changes nothing here. `beforeChange` cannot tell these two writes apart.
 */
async function keepLastPublicDate(params: {
  collectionSlug: string;
  id: string | number;
  doc: Record<string, unknown>;
  req: Parameters<CollectionAfterChangeHook>[0]["req"];
}): Promise<void> {
  const { collectionSlug, id, doc, req } = params;
  const row = (await req.payload.db.findOne({
    collection: collectionSlug,
    where: { id: { equals: id } },
    select: PUBLICATION_COLUMNS,
    req,
  })) as Record<string, unknown> | null;

  if (!row || row._status === "published" || row.contentUpdatedAt || !row.publishedAt) {
    return;
  }

  await req.payload.db.updateOne({
    collection: collectionSlug,
    id,
    // `updatedAt: null` keeps the stored value.
    data: { contentUpdatedAt: row.publishedAt, updatedAt: null },
    returning: false,
    req,
  });

  if ("contentUpdatedAt" in doc) {
    doc.contentUpdatedAt = row.publishedAt;
  }
}

function createPublicationAfterChange(
  collection: CollectionConfig,
  collectionOptions: NexloadSeoCollectionOptions,
  redirectsEnabled: boolean,
  redirectType: string | undefined,
): CollectionAfterChangeHook {
  const collectionSlug = collection.slug;
  const hasVersions = Boolean(collection.versions);
  const hasDrafts = hasDraftsEnabled(collection);
  const freshness = collectionOptions.freshness ?? [];

  return async ({ context, doc, operation, req }) => {
    const id = (doc as { id?: unknown } | undefined)?.id;

    // Only an update has an entry. An entry under the id of a new document is of a refused update of a deleted one.
    if (operation === "create" || id === undefined || id === null) {
      return doc;
    }

    const key = handoffKey(collectionSlug, id);
    const handoff = popStack<PublicationHandoff>(context, key);

    if (handoff?.mayLoseLastPublicDate) {
      await keepLastPublicDate({
        collectionSlug,
        id: id as string | number,
        doc: doc as Record<string, unknown>,
        req,
      });
    }

    if (handoff?.kind !== "public-update") {
      return doc;
    }

    const needsFreshnessCheck = freshness.length > 0;
    const needsRedirectCheck =
      redirectsEnabled &&
      typeof handoff.previousPublicPath === "string" &&
      typeof collectionOptions.path === "function";

    if (!needsFreshnessCheck && !needsRedirectCheck) {
      return doc;
    }

    const persistedDoc = (await req.payload.db.findOne({
      collection: collectionSlug,
      where: { id: { equals: id as string | number } },
      req,
    })) as Record<string, unknown> | null;

    if (!persistedDoc) {
      return doc;
    }

    if (needsFreshnessCheck) {
      const persistedFreshness = await digestFreshness(persistedDoc, freshness);
      const changed = freshness.some(
        (field) => persistedFreshness[field] !== handoff.previousFreshness?.[field],
      );
      const persistedContentUpdatedAt =
        typeof persistedDoc.contentUpdatedAt === "string" ? persistedDoc.contentUpdatedAt : null;

      if (changed && persistedContentUpdatedAt === (handoff.previousContentUpdatedAt ?? null)) {
        const nextTimestamp = new Date().toISOString();

        await req.payload.db.updateOne({
          collection: collectionSlug,
          id: id as string | number,
          data: { contentUpdatedAt: nextTimestamp },
          returning: false,
          req,
        });

        if (hasVersions) {
          const versionDoc = await findVersionToStamp({
            collectionSlug,
            hasDrafts,
            id: id as string | number,
            updatedAt: persistedDoc.updatedAt,
            req,
          });

          if (versionDoc) {
            await req.payload.db.updateVersion({
              collection: collectionSlug,
              id: versionDoc.id,
              versionData: {
                version: {
                  ...versionDoc.version,
                  contentUpdatedAt: nextTimestamp,
                },
              },
              returning: false,
              req,
            });
          }
        }

        if ("contentUpdatedAt" in (doc as Record<string, unknown>)) {
          (doc as Record<string, unknown>).contentUpdatedAt = nextTimestamp;
        }
      }
    }

    if (
      needsRedirectCheck &&
      typeof handoff.previousPublicPath === "string" &&
      typeof collectionOptions.path === "function"
    ) {
      const nextPath = collectionOptions.path(
        persistedDoc as { slug?: string | null } & Record<string, unknown>,
      );

      await writeRedirect({
        req,
        collection: collectionSlug,
        doc: { id: id as string | number },
        previousPath: handoff.previousPublicPath,
        nextPath,
        ...(redirectType === undefined ? {} : { redirectType }),
        logger: getDefaultLogger(),
      });
    }

    return doc;
  };
}

/** Attach public publication date hooks (`beforeChange` and `afterChange`) per configured collection. */
export function applyPublication(config: Config, options: NexloadSeoOptions): Config {
  const redirectsEnabled = options.redirects === true;
  const redirectsCollection = redirectsEnabled
    ? config.collections?.find(({ slug }) => slug === "redirects")
    : undefined;
  const redirectType = redirectsCollection && readRedirectType(redirectsCollection);

  const collections = (config.collections ?? []).map((collection) => {
    const collectionOptions = options.collections[collection.slug];

    if (!collectionOptions) {
      return collection;
    }

    return {
      ...collection,
      hooks: {
        ...collection.hooks,
        beforeOperation: [
          ...(collection.hooks?.beforeOperation ?? []),
          createPublicationBeforeOperation(collection.slug),
        ],
        beforeChange: [
          ...(collection.hooks?.beforeChange ?? []),
          createPublicationBeforeChange(collection, collectionOptions, redirectsEnabled),
        ],
        afterChange: [
          createPublicationAfterChange(
            collection,
            collectionOptions,
            redirectsEnabled,
            redirectType,
          ),
          ...(collection.hooks?.afterChange ?? []),
        ],
      },
    };
  });

  return {
    ...config,
    collections,
  };
}
