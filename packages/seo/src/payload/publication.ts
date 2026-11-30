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
};

function handoffKey(collectionSlug: string, id: unknown): string {
  return `nexload-seo:${collectionSlug}:${String(id)}`;
}

function hasDraftsEnabled(collection: CollectionConfig): boolean {
  return typeof collection.versions === "object" && Boolean(collection.versions.drafts);
}

function isNotFoundError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }

  return err.name === "NotFound" || (err as { status?: unknown }).status === 404;
}

function classifyWrite(params: {
  hasDrafts: boolean;
  operation: "create" | "update";
  incomingStatus: unknown;
  previousPublic: Record<string, unknown> | null;
}): PublicationWriteKind {
  const { hasDrafts, operation, incomingStatus, previousPublic } = params;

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
  hasDrafts: boolean;
  operation: "create" | "update";
  collectionSlug: string;
  originalDoc: Record<string, unknown> | undefined;
  req: Parameters<CollectionBeforeChangeHook>[0]["req"];
}): Promise<Record<string, unknown> | null> {
  const { hasDrafts, operation, collectionSlug, originalDoc, req } = args;

  if (operation !== "update") {
    return null;
  }

  if (!hasDrafts) {
    return originalDoc ?? null;
  }

  const id = originalDoc?.id;

  if (id === undefined || id === null) {
    return null;
  }

  try {
    const doc = await req.payload.findByID({
      collection: collectionSlug,
      id: id as string | number,
      draft: false,
      depth: 0,
      overrideAccess: true,
      req,
    });

    return (doc as Record<string, unknown> | null) ?? null;
  } catch (err) {
    if (isNotFoundError(err)) {
      return null;
    }

    throw err;
  }
}

function hasFreshnessChange(
  freshness: ReadonlyArray<string>,
  data: Record<string, unknown>,
  previousPublic: Record<string, unknown> | null,
): boolean {
  if (freshness.length === 0) {
    return false;
  }

  return freshness.some((field) => {
    const nextValue =
      field in data && data[field] !== undefined ? data[field] : previousPublic?.[field];
    const prevValue = previousPublic?.[field];

    return JSON.stringify(nextValue) !== JSON.stringify(prevValue);
  });
}

function computePublicationDates(params: {
  kind: PublicationWriteKind;
  data: Record<string, unknown>;
  previousPublic: Record<string, unknown> | null;
  freshness: ReadonlyArray<string>;
  now: string;
}): { publishedAt: string | null; contentUpdatedAt: string | null } {
  const { kind, data, previousPublic, freshness, now } = params;
  const prevPublishedAt =
    typeof previousPublic?.publishedAt === "string" ? previousPublic.publishedAt : null;
  const prevContentUpdatedAt =
    typeof previousPublic?.contentUpdatedAt === "string" ? previousPublic.contentUpdatedAt : null;

  if (kind === "draft-only") {
    return {
      publishedAt: prevPublishedAt,
      contentUpdatedAt: prevContentUpdatedAt,
    };
  }

  if (kind === "publish") {
    return {
      publishedAt: prevPublishedAt ?? now,
      contentUpdatedAt: now,
    };
  }

  return {
    publishedAt: prevPublishedAt,
    contentUpdatedAt: hasFreshnessChange(freshness, data, previousPublic)
      ? now
      : prevContentUpdatedAt,
  };
}

function createPublicationBeforeChange(
  collection: CollectionConfig,
  collectionOptions: NexloadSeoCollectionOptions,
): CollectionBeforeChangeHook {
  const hasDrafts = hasDraftsEnabled(collection);
  const freshness = collectionOptions.freshness ?? [];

  return async ({ data, operation, originalDoc, req }) => {
    const incoming = data as Record<string, unknown>;
    const previousPublic = await readPreviousPublicDoc({
      hasDrafts,
      operation,
      collectionSlug: collection.slug,
      originalDoc: originalDoc as Record<string, unknown> | undefined,
      req,
    });

    const kind = classifyWrite({
      hasDrafts,
      operation,
      incomingStatus: incoming._status,
      previousPublic,
    });

    const dates = computePublicationDates({
      kind,
      data: incoming,
      previousPublic,
      freshness,
      now: new Date().toISOString(),
    });

    incoming.publishedAt = dates.publishedAt;
    incoming.contentUpdatedAt = dates.contentUpdatedAt;

    const id = (originalDoc as { id?: unknown } | undefined)?.id ?? incoming.id;

    if (id !== undefined && id !== null) {
      const handoff: PublicationHandoff = { kind };

      if (
        previousPublic &&
        (!hasDrafts || previousPublic._status === "published") &&
        typeof collectionOptions.path === "function"
      ) {
        handoff.previousPublicPath = collectionOptions.path(
          previousPublic as { slug?: string | null } & Record<string, unknown>,
        );
      }

      req.context[handoffKey(collection.slug, id)] = handoff;
    }

    return incoming;
  };
}

function createPublicationAfterChange(
  collectionSlug: string,
  collectionOptions: NexloadSeoCollectionOptions,
  redirectsEnabled: boolean,
): CollectionAfterChangeHook {
  return async ({ doc, req }) => {
    const id = (doc as { id?: unknown } | undefined)?.id;

    if (id === undefined || id === null) {
      return doc;
    }

    const key = handoffKey(collectionSlug, id);
    const handoff = req.context[key] as PublicationHandoff | undefined;
    delete req.context[key];

    if (
      redirectsEnabled &&
      handoff?.kind === "public-update" &&
      typeof handoff.previousPublicPath === "string" &&
      typeof collectionOptions.path === "function"
    ) {
      const nextPath = collectionOptions.path(
        doc as { slug?: string | null } & Record<string, unknown>,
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
          createPublicationBeforeChange(collection, collectionOptions),
        ],
        afterChange: [
          ...(collection.hooks?.afterChange ?? []),
          createPublicationAfterChange(collection.slug, collectionOptions, redirectsEnabled),
        ],
      },
    };
  });

  return {
    ...config,
    collections,
  };
}
