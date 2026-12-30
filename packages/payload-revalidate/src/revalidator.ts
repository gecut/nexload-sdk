import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionSlug,
  DataFromCollectionSlug,
  DataFromGlobalSlug,
  GlobalAfterChangeHook,
  GlobalSlug,
  PayloadRequest,
  TypedLocale,
} from "payload";

import { logger, type Logger } from "@nexload-sdk/logger";

import type { BatchMeta } from "./batch.js";
import type {
  Ctx,
  Revalidator,
  RevalidatorOptions,
  Rules,
  Targets,
  Transport,
} from "./types.js";

import { createBatcher } from "./batch.js";
import { goneNames, tagNames } from "./own-tags.js";
import { createSender } from "./sender.js";
import {
  defaultIsPublic,
  type MainReader,
  type PublishedVersionsReader,
  resolveSnapshots,
} from "./visibility.js";
import {
  chunkBatch,
  isSafeTag,
  normalizeTargets,
  REVALIDATE_ENDPOINT,
} from "./wire.js";

const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_RETRIES = 2;
const DEFAULT_WAIT_CAP_MS = 5000;

function normalizePreviousDoc<D extends Record<string, unknown>>(
  previousDoc: D | undefined,
): D | undefined {
  if (!previousDoc || Object.keys(previousDoc).length === 0) {
    return undefined;
  }

  return previousDoc;
}

function resolveLocales(req: PayloadRequest): {
  locale: TypedLocale | null;
  locales: TypedLocale[];
} {
  const loc = req.payload.config.localization;

  if (!loc) {
    return { locale: null, locales: [] };
  }

  const locales = loc.localeCodes as TypedLocale[];
  const locale = (req.locale ?? loc.defaultLocale) as TypedLocale;

  return { locale, locales };
}

function resolveRule<T, C>(
  rule: T[] | ((ctx: C) => T[]) | undefined,
  ctx: C,
): T[] {
  if (typeof rule === "function") {
    return rule(ctx);
  }

  return Array.isArray(rule) ? rule : [];
}

function collectRuleTargets<D extends Record<string, unknown>>(input: {
  snapshots: D[];
  doc: D;
  previousDoc: D | undefined;
  operation: "create" | "update" | "delete";
  req: PayloadRequest;
  rules: Rules<D>;
  globalSlug: string | undefined;
}): Required<Targets> {
  const { snapshots, doc, previousDoc, operation, req, rules, globalSlug } =
    input;
  const { locale, locales } = resolveLocales(req);
  const removed = operation === "delete" || !snapshots.includes(doc);
  const targets: Required<Targets> = { tags: [], paths: [], expire: [] };

  for (const snapshot of snapshots) {
    const ctx: Ctx<D> = {
      doc: snapshot,
      previousDoc,
      locale,
      locales,
      operation,
      removed,
      req,
    };

    targets.tags.push(...resolveRule(rules.tags, ctx));
    targets.paths.push(...resolveRule(rules.paths, ctx));
    targets.expire.push(...resolveRule(rules.expire, ctx));
  }

  // The loader of a removed document throws, so its entry is never replaced in the background: with
  // "max" it would stay public. An invalid tag is left to the check of `tags`.
  const names = goneNames({ snapshots, doc, removed, globalSlug });
  const ownTags = targets.tags.filter(
    (tag) => isSafeTag(tag) && names.some((name) => tagNames(tag, name)),
  );

  return { ...targets, expire: [...ownTags, ...targets.expire] };
}

async function processHook<D extends Record<string, unknown>>(input: {
  operation: "create" | "update" | "delete";
  doc: D;
  previousDoc: D | undefined;
  req: PayloadRequest;
  rules: Rules<D>;
  meta: BatchMeta;
  readMain: MainReader;
  readPublishedVersions: PublishedVersionsReader;
  batcher: ReturnType<typeof createBatcher>;
  log: Logger;
}): Promise<void> {
  const {
    operation,
    doc,
    previousDoc,
    req,
    rules,
    meta,
    readMain,
    readPublishedVersions,
    batcher,
    log,
  } = input;

  const isPublic = rules.isPublic ?? defaultIsPublic;
  const snapshots = await resolveSnapshots({
    operation,
    doc,
    previousDoc,
    isPublic,
    readMain,
    readPublishedVersions,
  });

  if (snapshots.length === 0) {
    return;
  }

  const normalizedPrev = normalizePreviousDoc(previousDoc);
  const rawTargets = collectRuleTargets({
    snapshots,
    doc,
    previousDoc: normalizedPrev,
    operation,
    req,
    rules,
    globalSlug: meta.global,
  });
  const { batch, invalid } = normalizeTargets(rawTargets);

  if (invalid.length > 0) {
    log.warn(
      {
        event: "revalidate.target.dropped",
        ...meta,
        invalid,
        outcome: "dropped",
      },
      "invalid revalidate target dropped",
    );
  }

  if (batch.tags.length === 0 && batch.paths.length === 0) {
    return;
  }

  batcher.add(req, batch, meta);
}

/**
 * Internal factory accepting a custom transport for testing.
 */
export function createRevalidatorWith(
  options: RevalidatorOptions,
  transport: Transport,
): Revalidator {
  const log = (options.logger ?? logger).child({
    module: "payload-revalidate",
  });

  if (options.enabled === false) {
    log.debug(
      { event: "revalidate.client.disabled" },
      "payload-revalidate disabled",
    );

    return {
      hooks() {
        return {
          afterChange: [({ doc }) => doc],
          afterDelete: [({ doc }) => doc],
        };
      },
      globalHooks() {
        return {
          afterChange: [({ doc }) => doc],
        };
      },
      async send() {},
      async flush() {},
    };
  }

  if (typeof options.url !== "string" || options.url.trim().length === 0) {
    throw new TypeError("payload-revalidate: url is required");
  }

  const batcher = createBatcher({
    transport,
    logger: log,
    waitCapMs: DEFAULT_WAIT_CAP_MS,
  });
  const inFlightSends = new Set<Promise<void>>();

  return {
    hooks<S extends CollectionSlug>(
      slug: S,
      rules: Rules<DataFromCollectionSlug<S>>,
    ): {
      afterChange: CollectionAfterChangeHook[];
      afterDelete: CollectionAfterDeleteHook[];
    } {
      type Doc = DataFromCollectionSlug<S> & Record<string, unknown>;

      const afterChange: CollectionAfterChangeHook = async ({
        doc,
        previousDoc,
        operation,
        req,
        collection,
      }) => {
        try {
          if (
            req.context.skipRevalidate === true ||
            collection.slug !== slug
          ) {
            return doc;
          }

          const record = doc as unknown as Doc;
          const prevRecord = previousDoc as unknown as Doc | undefined;
          const id = (record as { id?: string | number }).id;

          await processHook<Doc>({
            operation,
            doc: record,
            previousDoc: prevRecord,
            req,
            rules: rules as unknown as Rules<Doc>,
            meta: {
              collection: slug,
              id,
            },
            readMain: () =>
              req.payload.db.findOne({
                collection: slug,
                where: {
                  id: { equals: id },
                },
                req,
              }) as Promise<Record<string, unknown> | null>,
            readPublishedVersions: async () => {
              // Local API (not db adapter) so localized fields are flattened
              // to the request locale like every other doc given to rules.
              const result = await req.payload.findVersions({
                collection: slug as never,
                where: {
                  and: [
                    { parent: { equals: id } },
                    { "version._status": { equals: "published" } },
                  ],
                },
                sort: "-createdAt",
                limit: 2,
                locale: (req.locale ?? undefined) as never,
                depth: 0,
                overrideAccess: true,
                req,
              });

              return result.docs.map((entry) => ({
                ...(entry.version as Record<string, unknown>),
                id,
              }));
            },
            batcher,
            log,
          });
        } catch (err) {
          log.error(
            {
              event: "revalidate.hook.failed",
              collection: slug,
              id: (doc as { id?: string | number }).id,
              err,
            },
            "revalidate hook failed",
          );
        }

        return doc;
      };

      const afterDelete: CollectionAfterDeleteHook = async ({
        doc,
        req,
        collection,
      }) => {
        try {
          if (
            req.context.skipRevalidate === true ||
            collection.slug !== slug
          ) {
            return doc;
          }

          const record = doc as unknown as Doc;

          await processHook<Doc>({
            operation: "delete",
            doc: record,
            previousDoc: undefined,
            req,
            rules: rules as unknown as Rules<Doc>,
            meta: {
              collection: slug,
              id: (record as { id?: string | number }).id,
            },
            readMain: async () => null,
            readPublishedVersions: async () => [],
            batcher,
            log,
          });
        } catch (err) {
          log.error(
            {
              event: "revalidate.hook.failed",
              collection: slug,
              id: (doc as { id?: string | number }).id,
              err,
            },
            "revalidate hook failed",
          );
        }

        return doc;
      };

      return {
        afterChange: [afterChange],
        afterDelete: [afterDelete],
      };
    },

    globalHooks<S extends GlobalSlug>(
      slug: S,
      rules: Rules<DataFromGlobalSlug<S>>,
    ): {
      afterChange: GlobalAfterChangeHook[];
    } {
      type Doc = DataFromGlobalSlug<S> & Record<string, unknown>;

      const afterChange: GlobalAfterChangeHook = async ({
        doc,
        previousDoc,
        req,
        global,
      }) => {
        try {
          if (req.context.skipRevalidate === true || global.slug !== slug) {
            return doc;
          }

          const record = doc as unknown as Doc;
          const prevRecord = previousDoc as unknown as Doc | undefined;

          await processHook<Doc>({
            operation: "update",
            doc: record,
            previousDoc: prevRecord,
            req,
            rules: rules as unknown as Rules<Doc>,
            meta: { global: slug },
            readMain: () =>
              req.payload.db.findGlobal({
                slug,
                req,
              }) as Promise<Record<string, unknown> | null>,
            readPublishedVersions: async () => {
              const result = await req.payload.findGlobalVersions({
                slug: slug as never,
                where: { "version._status": { equals: "published" } },
                sort: "-createdAt",
                limit: 2,
                locale: (req.locale ?? undefined) as never,
                depth: 0,
                overrideAccess: true,
                req,
              });

              return result.docs.map(
                (entry) => entry.version as Record<string, unknown>,
              );
            },
            batcher,
            log,
          });
        } catch (err) {
          log.error(
            {
              event: "revalidate.hook.failed",
              global: slug,
              err,
            },
            "revalidate global hook failed",
          );
        }

        return doc;
      };

      return {
        afterChange: [afterChange],
      };
    },

    send(targets: Targets): Promise<void> {
      const task = (async () => {
        const { batch, invalid } = normalizeTargets(targets);

        if (invalid.length > 0) {
          throw new TypeError(
            `payload-revalidate: invalid targets: ${invalid.join(", ")}`,
          );
        }

        const chunks = chunkBatch(batch);
        let firstError: unknown;
        let hasError = false;

        for (const chunk of chunks) {
          try {
            await transport(chunk);
          } catch (err) {
            if (!hasError) {
              firstError = err;
              hasError = true;
            }
          }
        }

        if (hasError) {
          throw firstError;
        }
      })();

      inFlightSends.add(task);
      const cleanup = () => {
        inFlightSends.delete(task);
      };

      task.then(cleanup, cleanup);

      return task;
    },

    async flush(): Promise<void> {
      const deadline = Date.now() + DEFAULT_WAIT_CAP_MS;

      await batcher.flush(deadline);

      while (inFlightSends.size > 0) {
        const remaining = deadline - Date.now();

        if (remaining <= 0) {
          log.warn(
            { event: "revalidate.flush.timeout", outcome: "timeout" },
            "revalidate.flush.timeout",
          );

          return;
        }

        let timer: ReturnType<typeof setTimeout> | undefined;
        const timedOut = await Promise.race([
          Promise.allSettled(inFlightSends).then(() => false),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(true), remaining);
          }),
        ]);

        if (timer !== undefined) {
          clearTimeout(timer);
        }

        if (timedOut) {
          log.warn(
            { event: "revalidate.flush.timeout", outcome: "timeout" },
            "revalidate.flush.timeout",
          );

          return;
        }
      }
    },
  };
}

/**
 * Creates a Payload revalidator that normalizes, chunks, and POSTs cache invalidations.
 */
export function createRevalidator(options: RevalidatorOptions): Revalidator {
  if (options.enabled === false) {
    return createRevalidatorWith(options, async () => {});
  }

  if (typeof options.url !== "string" || options.url.trim().length === 0) {
    throw new TypeError("payload-revalidate: url is required");
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (
    typeof timeoutMs !== "number" ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0
  ) {
    throw new TypeError(
      "payload-revalidate: timeoutMs must be a finite number > 0",
    );
  }

  const retries = options.retries ?? DEFAULT_RETRIES;

  if (
    typeof retries !== "number" ||
    !Number.isInteger(retries) ||
    retries < 0
  ) {
    throw new TypeError(
      "payload-revalidate: retries must be a finite integer >= 0",
    );
  }

  const log = (options.logger ?? logger).child({
    module: "payload-revalidate",
  });
  const transport = createSender({
    url: options.url,
    endpoint: options.endpoint ?? REVALIDATE_ENDPOINT,
    timeoutMs,
    retries,
    secret: options.secret,
    logger: log,
  });

  return createRevalidatorWith(options, transport);
}
