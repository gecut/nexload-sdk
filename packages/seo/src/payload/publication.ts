import type {
  CollectionAfterChangeHook,
  CollectionBeforeChangeHook,
  CollectionConfig,
  Config,
  Field,
  FieldHook,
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

type FreshnessContextState = {
  kind: PublicationWriteKind;
  previousContentUpdatedAt: string | null;
  publishTimestamp: string;
  previousFreshnessValues: Record<string, unknown>;
};

function handoffKey(collectionSlug: string, id: unknown): string {
  return `nexload-seo:${collectionSlug}:${String(id)}`;
}

function freshnessKey(collectionSlug: string): string {
  return `nexload-seo:freshness:${collectionSlug}`;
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
    const isolatedReq = Object.assign(Object.create(req), req, { context: {} });
    const doc = await req.payload.findByID({
      collection: collectionSlug,
      id: id as string | number,
      draft: false,
      depth: 0,
      overrideAccess: true,
      req: isolatedReq,
    });

    return (doc as Record<string, unknown> | null) ?? null;
  } catch (err) {
    if (isNotFoundError(err)) {
      return null;
    }

    throw err;
  }
}

function createPublicationBeforeChange(
  collection: CollectionConfig,
  collectionOptions: NexloadSeoCollectionOptions,
): CollectionBeforeChangeHook {
  const hasDrafts = hasDraftsEnabled(collection);
  const freshness = collectionOptions.freshness ?? [];

  return async ({ context, data, operation, originalDoc, req }) => {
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

    const now = new Date().toISOString();
    const prevPublishedAt =
      typeof previousPublic?.publishedAt === "string" ? previousPublic.publishedAt : null;
    const prevContentUpdatedAt =
      typeof previousPublic?.contentUpdatedAt === "string" ? previousPublic.contentUpdatedAt : null;

    incoming.publishedAt = kind === "publish" ? (prevPublishedAt ?? now) : prevPublishedAt;
    incoming.contentUpdatedAt = kind === "publish" ? now : prevContentUpdatedAt;

    const previousFreshnessValues: Record<string, unknown> = {};

    for (const field of freshness) {
      previousFreshnessValues[field] = previousPublic?.[field];
    }

    context[freshnessKey(collection.slug)] = {
      kind,
      previousContentUpdatedAt: prevContentUpdatedAt,
      publishTimestamp: now,
      previousFreshnessValues,
    } satisfies FreshnessContextState;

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

      context[handoffKey(collection.slug, id)] = handoff;
    }

    return incoming;
  };
}

function createContentUpdatedAtBeforeChange(
  collectionSlug: string,
  collectionOptions: NexloadSeoCollectionOptions,
): FieldHook {
  const freshness = collectionOptions.freshness ?? [];

  return async ({ context, siblingData }) => {
    // Payload's traverseFields runs field hooks via Promise.all, so earlier
    // synchronous field hooks only write back to siblingData after one microtask.
    await Promise.resolve();

    const key = freshnessKey(collectionSlug);
    const state = context[key] as FreshnessContextState | undefined;
    delete context[key];

    if (!state) {
      return undefined;
    }

    if (state.kind === "draft-only") {
      return state.previousContentUpdatedAt;
    }

    if (state.kind === "publish") {
      return state.publishTimestamp;
    }

    if (freshness.length === 0) {
      return state.previousContentUpdatedAt;
    }

    const sibling = siblingData as Record<string, unknown>;
    const changed = freshness.some((field) => {
      const nextValue =
        field in sibling && sibling[field] !== undefined
          ? sibling[field]
          : state.previousFreshnessValues[field];

      return JSON.stringify(nextValue) !== JSON.stringify(state.previousFreshnessValues[field]);
    });

    return changed ? new Date().toISOString() : state.previousContentUpdatedAt;
  };
}

function attachContentUpdatedAtHook(fields: Field[], hook: FieldHook): Field[] {
  return fields.map((field) => {
    if (field.type === "date" && field.name === "contentUpdatedAt") {
      return {
        ...field,
        hooks: {
          ...field.hooks,
          beforeChange: [...(field.hooks?.beforeChange ?? []), hook],
        },
      };
    }

    if (field.type === "tabs") {
      return {
        ...field,
        tabs: field.tabs.map((tab) => ({
          ...tab,
          fields: attachContentUpdatedAtHook(tab.fields, hook),
        })),
      };
    }

    if ((field.type === "row" || field.type === "collapsible") && Array.isArray(field.fields)) {
      return {
        ...field,
        fields: attachContentUpdatedAtHook(field.fields, hook),
      };
    }

    return field;
  });
}

function createPublicationAfterChange(
  collectionSlug: string,
  collectionOptions: NexloadSeoCollectionOptions,
  redirectsEnabled: boolean,
): CollectionAfterChangeHook {
  return async ({ context, doc, req }) => {
    const id = (doc as { id?: unknown } | undefined)?.id;

    if (id === undefined || id === null) {
      return doc;
    }

    const key = handoffKey(collectionSlug, id);
    const handoff = context[key] as PublicationHandoff | undefined;
    delete context[key];

    if (
      redirectsEnabled &&
      handoff?.kind === "public-update" &&
      typeof handoff.previousPublicPath === "string" &&
      typeof collectionOptions.path === "function"
    ) {
      const persistedDoc = await req.payload.findByID({
        collection: collectionSlug,
        id: id as string | number,
        draft: false,
        depth: 0,
        overrideAccess: true,
        req,
      });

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

    const contentUpdatedAtHook = createContentUpdatedAtBeforeChange(
      collection.slug,
      collectionOptions,
    );

    return {
      ...collection,
      fields: attachContentUpdatedAtHook(collection.fields, contentUpdatedAtHook),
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
