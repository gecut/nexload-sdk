import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionSlug,
  DataFromCollectionSlug,
  DataFromGlobalSlug,
  FlattenedField,
  GlobalAfterChangeHook,
  GlobalSlug,
  PayloadRequest,
  SanitizedGlobalConfig,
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
import { flattenLocales } from "./localized.js";
import {
  collectionLookups,
  globalLookups,
  LookupError,
  type Lookups,
} from "./lookups.js";
import { goneNames, tagNames } from "./own-tags.js";
import { createSender } from "./sender.js";
import { defaultIsPublic, resolveSnapshots } from "./visibility.js";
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

/**
 * Payload gives the hooks of a restored version a document with all locales, unlike every other write:
 * the previous one of a collection, and the new one of a global. The rules and `isPublic` get it in
 * the locale of the request.
 */
function flattenRestored<D extends Record<string, unknown>>(
  doc: D,
  fields: FlattenedField[],
  req: PayloadRequest,
): D {
  const { localization } = req.payload.config;

  if (
    !localization ||
    req.context.isRestoringVersion !== true ||
    req.locale === "all"
  ) {
    return doc;
  }

  return flattenLocales(
    doc,
    fields,
    req.locale ?? localization.defaultLocale,
    localization.localeCodes,
  );
}

/**
 * Gives the document of a global. After the restore of a version Payload passes the row of the new
 * version, which has the document under `version` and a `_status` that is always "draft".
 */
function globalDocument<D extends Record<string, unknown>>(
  doc: D,
  global: SanitizedGlobalConfig,
  req: PayloadRequest,
): D {
  const { version } = doc;

  if (
    req.context.isRestoringVersion !== true ||
    typeof version !== "object" ||
    version === null ||
    global.flattenedFields.some(({ name }) => name === "version")
  ) {
    return doc;
  }

  return flattenRestored(version as D, global.flattenedFields, req);
}

/**
 * Warns when `select` or a read access rule left out a field that decides what is public. The hook
 * cannot tell then what the write changed.
 */
function warnWhenStripped(input: {
  doc: Record<string, unknown>;
  previousDoc: Record<string, unknown> | undefined;
  hasDrafts: boolean;
  meta: BatchMeta;
  log: Logger;
}): void {
  const { doc, previousDoc, hasDrafts, meta, log } = input;
  const missing: string[] = [];

  if (hasDrafts && doc._status === undefined) {
    missing.push("_status");
  }

  if (doc.slug === undefined && previousDoc?.slug != null) {
    missing.push("slug");
  }

  if (missing.length > 0) {
    log.warn(
      { event: "revalidate.document.stripped", ...meta, missing },
      "The hook got a document without all fields, so it can send the wrong targets. Put `_status`, `deletedAt`, `updatedAt` and the fields that the rules read in `forceSelect`",
    );
  }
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

/** Adds the valid targets to the batch of the request and warns about the others. */
function addTargets(input: {
  req: PayloadRequest;
  targets: Targets;
  meta: BatchMeta;
  batcher: ReturnType<typeof createBatcher>;
  log: Logger;
}): void {
  const { req, targets, meta, batcher, log } = input;
  const { batch, invalid } = normalizeTargets(targets);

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

async function processHook<D extends Record<string, unknown>>(input: {
  operation: "create" | "update" | "delete";
  doc: D;
  previousDoc: D | undefined;
  req: PayloadRequest;
  rules: Rules<D>;
  meta: BatchMeta;
  hasDrafts: boolean;
  lookups: Lookups;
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
    hasDrafts,
    lookups,
    batcher,
    log,
  } = input;

  warnWhenStripped({ doc, previousDoc, hasDrafts, meta, log });

  const isPublic = rules.isPublic ?? defaultIsPublic;
  const snapshots = await resolveSnapshots({
    operation,
    doc,
    previousDoc,
    isPublic,
    ...lookups,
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

  addTargets({ req, targets: rawTargets, meta, batcher, log });
}

/** A delete looks nothing up: its document is the last public one. */
const NO_LOOKUPS: Lookups = {
  readMain: async () => null,
  readPublishedVersions: async () => [],
};

/**
 * True when the ID belongs to a started transaction. An adapter without transactions leaves a promise of `null` on the
 * request, and a start that failed leaves a rejected one.
 */
async function isTransaction(
  id: PayloadRequest["transactionID"],
): Promise<boolean> {
  try {
    return Boolean(await id);
  } catch {
    return false;
  }
}

/**
 * Runs the work of one hook. An error is logged and does not fail the save, with one exception: a failed lookup in a
 * transaction. That transaction is rolled back or can no longer commit, so a save that reports success would be lost.
 * The original error goes to Payload, which rolls back and reports it.
 */
async function guardHook(input: {
  req: PayloadRequest;
  meta: BatchMeta;
  message: string;
  log: Logger;
  run: () => Promise<void>;
}): Promise<void> {
  const { req, meta, message, log, run } = input;
  // A failed lookup can clear it.
  const { transactionID } = req;

  try {
    await run();
  } catch (err) {
    const isLookup = err instanceof LookupError;

    if (isLookup && (await isTransaction(transactionID))) {
      throw err.cause;
    }

    log.error(
      {
        event: "revalidate.hook.failed",
        ...meta,
        err: isLookup ? err.cause : err,
      },
      message,
    );
  }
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
      enqueue() {},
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
        if (req.context.skipRevalidate === true || collection.slug !== slug) {
          return doc;
        }

        const meta = { collection: slug, id: doc.id as string | number };

        await guardHook({
          req,
          meta,
          message: "revalidate hook failed",
          log,
          run: () =>
            processHook<Doc>({
              operation,
              doc: doc as Doc,
              previousDoc:
                previousDoc &&
                flattenRestored(
                  previousDoc as Doc,
                  collection.flattenedFields,
                  req,
                ),
              req,
              rules: rules as unknown as Rules<Doc>,
              meta,
              hasDrafts: Boolean(collection.versions?.drafts),
              lookups: collectionLookups({ req, collection, id: meta.id, log }),
              batcher,
              log,
            }),
        });

        return doc;
      };

      const afterDelete: CollectionAfterDeleteHook = async ({
        doc,
        req,
        collection,
      }) => {
        if (req.context.skipRevalidate === true || collection.slug !== slug) {
          return doc;
        }

        const meta = { collection: slug, id: doc.id as string | number };

        await guardHook({
          req,
          meta,
          message: "revalidate hook failed",
          log,
          run: () =>
            processHook<Doc>({
              operation: "delete",
              doc: doc as Doc,
              previousDoc: undefined,
              req,
              rules: rules as unknown as Rules<Doc>,
              meta,
              hasDrafts: Boolean(collection.versions?.drafts),
              lookups: NO_LOOKUPS,
              batcher,
              log,
            }),
        });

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
        if (req.context.skipRevalidate === true || global.slug !== slug) {
          return doc;
        }

        const meta = { global: slug };

        await guardHook({
          req,
          meta,
          message: "revalidate global hook failed",
          log,
          run: () =>
            processHook<Doc>({
              operation: "update",
              doc: globalDocument(doc as Doc, global, req),
              previousDoc: previousDoc as Doc | undefined,
              req,
              rules: rules as unknown as Rules<Doc>,
              meta,
              hasDrafts: Boolean(global.versions?.drafts),
              lookups: globalLookups({ req, global, log }),
              batcher,
              log,
            }),
        });

        return doc;
      };

      return {
        afterChange: [afterChange],
      };
    },

    enqueue(req: PayloadRequest, targets: Targets): void {
      try {
        if (req.context.skipRevalidate !== true) {
          addTargets({ req, targets, meta: {}, batcher, log });
        }
      } catch (err) {
        log.error(
          { event: "revalidate.enqueue.failed", err },
          "The targets were not added to the batch",
        );
      }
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
