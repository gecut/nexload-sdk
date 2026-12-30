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

import type { NexloadSeoCollectionOptions, NexloadSeoOptions } from "./options.js";

import { toRedirectKey } from "../url.js";
import { writeRedirect } from "./redirects.js";

let defaultLogger: Logger | undefined;

function getDefaultLogger(): Logger {
  return (defaultLogger ??= logger.child({ module: "payload-seo" }));
}

export type PublicationWriteKind = "draft-only" | "publish" | "public-update";

export type PublicationHandoff = {
  kind: PublicationWriteKind;
  previousPublicPath?: string;
  previousContentUpdatedAt?: string | null;
  previousFreshnessValues?: Record<string, unknown>;
};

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

function hasDraftsEnabled(collection: CollectionConfig): boolean {
  return typeof collection.versions === "object" && Boolean(collection.versions.drafts);
}

function classifyWrite(params: {
  hasDrafts: boolean;
  operation: "create" | "update";
  incomingStatus: unknown;
  isTrashing: boolean;
  isRestoringAsDraft: boolean;
  previousPublic: Record<string, unknown> | null;
}): PublicationWriteKind {
  const { hasDrafts, operation, incomingStatus, isTrashing, isRestoringAsDraft, previousPublic } =
    params;

  if (isTrashing || isRestoringAsDraft) {
    return "draft-only";
  }

  if (!hasDrafts) {
    return operation === "create" ? "publish" : "public-update";
  }

  if (incomingStatus !== "published") {
    return "draft-only";
  }

  if (!previousPublic || previousPublic._status !== "published") {
    return "publish";
  }

  return "public-update";
}

async function readPreviousPublicDoc(args: {
  operation: "create" | "update";
  collectionSlug: string;
  originalDoc: Record<string, unknown> | undefined;
  req: Parameters<CollectionBeforeChangeHook>[0]["req"];
}): Promise<Record<string, unknown> | null> {
  const { operation, collectionSlug, originalDoc, req } = args;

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
    const previousPublic = await readPreviousPublicDoc({
      operation,
      collectionSlug: collection.slug,
      originalDoc: originalDoc as Record<string, unknown> | undefined,
      req,
    });

    const kind = classifyWrite({
      hasDrafts,
      operation,
      incomingStatus: incoming._status,
      isTrashing,
      isRestoringAsDraft,
      previousPublic,
    });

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

    const now = new Date().toISOString();
    const prevPublishedAt =
      typeof previousPublic?.publishedAt === "string" ? previousPublic.publishedAt : null;
    const prevContentUpdatedAt =
      typeof previousPublic?.contentUpdatedAt === "string" ? previousPublic.contentUpdatedAt : null;

    incoming.publishedAt = kind === "publish" ? (prevPublishedAt ?? now) : prevPublishedAt;
    incoming.contentUpdatedAt = kind === "publish" ? now : prevContentUpdatedAt;

    const id = (originalDoc as { id?: unknown } | undefined)?.id ?? incoming.id;

    if (id !== undefined && id !== null) {
      const handoff: PublicationHandoff = { kind };

      if (kind === "public-update") {
        handoff.previousContentUpdatedAt = prevContentUpdatedAt;

        if (freshness.length > 0) {
          const previousFreshnessValues: Record<string, unknown> = {};

          for (const field of freshness) {
            previousFreshnessValues[field] = previousPublic?.[field];
          }

          handoff.previousFreshnessValues = previousFreshnessValues;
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

      pushStack(context, handoffKey(collection.slug, id), handoff);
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

function createPublicationAfterChange(
  collection: CollectionConfig,
  collectionOptions: NexloadSeoCollectionOptions,
  redirectsEnabled: boolean,
): CollectionAfterChangeHook {
  const collectionSlug = collection.slug;
  const hasVersions = Boolean(collection.versions);
  const hasDrafts = hasDraftsEnabled(collection);
  const freshness = collectionOptions.freshness ?? [];

  return async ({ context, doc, req }) => {
    const id = (doc as { id?: unknown } | undefined)?.id;

    if (id === undefined || id === null) {
      return doc;
    }

    const key = handoffKey(collectionSlug, id);
    const handoff = popStack<PublicationHandoff>(context, key);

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
      const previousValues = handoff.previousFreshnessValues ?? {};
      const changed = freshness.some(
        (field) => JSON.stringify(persistedDoc[field]) !== JSON.stringify(previousValues[field]),
      );
      const persistedContentUpdatedAt =
        typeof persistedDoc.contentUpdatedAt === "string" ? persistedDoc.contentUpdatedAt : null;

      if (changed && persistedContentUpdatedAt === (handoff.previousContentUpdatedAt ?? null)) {
        const nextTimestamp = new Date().toISOString();

        await req.payload.db.updateOne({
          collection: collectionSlug,
          id: id as string | number,
          data: { contentUpdatedAt: nextTimestamp },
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
        logger: getDefaultLogger(),
      });
    }

    return doc;
  };
}

/** Attach public publication date hooks (`beforeChange` and `afterChange`) per configured collection. */
export function applyPublication(config: Config, options: NexloadSeoOptions): Config {
  const redirectsEnabled = options.redirects === true;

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
          createPublicationAfterChange(collection, collectionOptions, redirectsEnabled),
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
