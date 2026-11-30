import type {
  CollectionAfterChangeHook,
  CollectionBeforeChangeHook,
  CollectionConfig,
  Config,
} from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { logger } from "@nexload-sdk/logger";

import type { NexloadSeoCollectionOptions, NexloadSeoOptions } from "./options";

import { writeRedirect } from "./redirects";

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

function pushHandoff(
  context: Record<string, unknown>,
  key: string,
  handoff: PublicationHandoff,
): void {
  const existing = context[key];

  if (Array.isArray(existing)) {
    existing.push(handoff);
  } else {
    context[key] = [handoff];
  }
}

function popHandoff(
  context: Record<string, unknown>,
  key: string,
): PublicationHandoff | undefined {
  const existing = context[key];

  if (!Array.isArray(existing) || existing.length === 0) {
    return undefined;
  }

  const handoff = existing.pop() as PublicationHandoff | undefined;

  if (existing.length === 0) {
    delete context[key];
  }

  return handoff;
}

function hasDraftsEnabled(collection: CollectionConfig): boolean {
  return typeof collection.versions === "object" && Boolean(collection.versions.drafts);
}

function classifyWrite(params: {
  hasDrafts: boolean;
  operation: "create" | "update";
  incomingStatus: unknown;
  isTrashing: boolean;
  previousPublic: Record<string, unknown> | null;
}): PublicationWriteKind {
  const { hasDrafts, operation, incomingStatus, isTrashing, previousPublic } = params;

  if (isTrashing) {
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

  return (doc as Record<string, unknown> | null) ?? null;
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
      previousPublic,
    });

    if (redirectsEnabled && kind === "public-update" && !(await req.transactionID)) {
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

    if (!isTrashing && id !== undefined && id !== null) {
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

      pushHandoff(context, handoffKey(collection.slug, id), handoff);
    }

    return incoming;
  };
}

function createPublicationAfterChange(
  collection: CollectionConfig,
  collectionOptions: NexloadSeoCollectionOptions,
  redirectsEnabled: boolean,
): CollectionAfterChangeHook {
  const collectionSlug = collection.slug;
  const hasVersions = Boolean(collection.versions);
  const freshness = collectionOptions.freshness ?? [];

  return async ({ context, doc, req }) => {
    const id = (doc as { id?: unknown } | undefined)?.id;

    if (id === undefined || id === null) {
      return doc;
    }

    const key = handoffKey(collectionSlug, id);
    const handoff = popHandoff(context, key);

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
          const versions = await req.payload.db.findVersions({
            collection: collectionSlug,
            where: { parent: { equals: id as string | number } },
            sort: "-updatedAt",
            limit: 1,
            req,
          });
          const versionDoc = versions.docs[0];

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
