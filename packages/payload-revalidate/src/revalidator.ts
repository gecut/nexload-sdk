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

import { setImmediate } from "node:timers/promises";

import { logger, type Logger } from "@nexload-sdk/logger";

import type {
  BatchMeta,
  Ctx,
  Revalidator,
  RevalidatorOptions,
  Rules,
  Targets,
  Transport,
  WireBatch,
} from "./types.js";

import { type Batcher, createBatcher } from "./batch.js";
import { createLane } from "./lane.js";
import { flattenLocales } from "./localized.js";
import {
  collectionLookups,
  globalLookups,
  isTransaction,
  LookupError,
  type Lookups,
  type StoredSlugs,
} from "./lookups.js";
import { goneNames, tagNames } from "./own-tags.js";
import { backoffMs, createSender, sleep } from "./sender.js";
import { defaultIsPublic, resolveSnapshots } from "./visibility.js";
import {
  chunkBatch,
  isSafeTag,
  normalizeTargets,
  REVALIDATE_ENDPOINT,
} from "./wire.js";

const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_RETRIES = 2;
const DEFAULT_RETRY_FOR_MS = 60_000;
const DEFAULT_WAIT_CAP_MS = 5000;
const DEFAULT_FLUSH_MS = 5000;
/** The longest time of a timer. A longer one would end at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

function checkTimeout(timeoutMs: number): void {
  if (
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > MAX_TIMER_MS
  ) {
    throw new TypeError(
      `payload-revalidate: timeoutMs must be a number > 0 and <= ${MAX_TIMER_MS}`,
    );
  }
}

/** `fetch` refuses every other URL each time, and its error quotes the whole URL, also a password in it. */
function checkUrl(url: string): void {
  const parsed = URL.canParse(url) ? new URL(url) : undefined;

  if (
    !parsed ||
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password
  ) {
    // Without the value, because this error reaches the log too.
    throw new TypeError(
      "payload-revalidate: url must be an http or https URL without a username and password",
    );
  }
}

/** Sends one chunk and tries again after a temporary error, `retries` times. Throws the last error. */
async function sendWithRetries(
  transport: Transport,
  chunk: WireBatch,
  retries: number,
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    const canRetry = attempt <= retries;
    const outcome = await transport(
      chunk,
      {},
      { attempt, canRetry: () => canRetry },
    );

    if (outcome.status === "sent") {
      return;
    }

    if (outcome.status === "failed" || !canRetry) {
      throw outcome.error;
    }

    await sleep(backoffMs(attempt));
  }
}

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

  // After a restore the key is there with `undefined` when the locale of the request has no slug.
  if (!("slug" in doc) && previousDoc?.slug != null) {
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
  slugs: StoredSlugs | undefined;
  globalSlug: string | undefined;
}): Required<Targets> {
  const {
    snapshots,
    doc,
    previousDoc,
    operation,
    req,
    rules,
    slugs,
    globalSlug,
  } = input;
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

  // The loader of a removed document or an old slug throws, so its entry is never replaced in the
  // background: with "max" it would stay public. An invalid tag is left to the check of `tags`.
  const names = goneNames({ snapshots, doc, removed, slugs, globalSlug });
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
  batcher: Batcher;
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
  batcher: Batcher;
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

  // With two snapshots the document was public before the write and is now.
  const slugs =
    snapshots.length === 2 ? await lookups.readSlugs?.() : undefined;
  const normalizedPrev = normalizePreviousDoc(previousDoc);
  const rawTargets = collectRuleTargets({
    snapshots,
    doc,
    previousDoc: normalizedPrev,
    operation,
    req,
    rules,
    slugs,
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
      async flush() {
        return true;
      },
    };
  }

  if (typeof options.url !== "string" || options.url.trim().length === 0) {
    throw new TypeError("payload-revalidate: url is required");
  }

  checkUrl(options.url);

  const {
    retries = DEFAULT_RETRIES,
    retryForMs = DEFAULT_RETRY_FOR_MS,
  } = options;

  if (!Number.isInteger(retries) || retries < 0) {
    throw new TypeError(
      "payload-revalidate: retries must be a finite integer >= 0",
    );
  }

  if (!Number.isFinite(retryForMs) || retryForMs < 0) {
    throw new TypeError(
      "payload-revalidate: retryForMs must be a finite number >= 0",
    );
  }

  const lane = createLane({ transport, logger: log, retries, retryForMs });
  const batcher = createBatcher({
    lane,
    logger: log,
    waitCapMs: DEFAULT_WAIT_CAP_MS,
  });
  const openSends = new Set<Promise<void>>();
  let failedSends = 0;
  const countLost = (): number =>
    batcher.dropped + lane.givenUp + failedSends;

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
          run: () => {
            const flatPrevious =
              previousDoc &&
              flattenRestored(
                previousDoc as Doc,
                collection.flattenedFields,
                req,
              );

            return processHook<Doc>({
              operation,
              doc: doc as Doc,
              previousDoc: flatPrevious,
              req,
              rules: rules as unknown as Rules<Doc>,
              meta,
              hasDrafts: Boolean(collection.versions?.drafts),
              lookups: collectionLookups({
                req,
                collection,
                id: meta.id,
                isOverDraft: flatPrevious?._status === "draft",
                previousSlug: previousDoc?.slug,
                log,
              }),
              batcher,
              log,
            });
          },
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
            await sendWithRetries(transport, chunk, retries);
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

      openSends.add(task);
      task.then(
        () => openSends.delete(task),
        () => {
          openSends.delete(task);
          failedSends += 1;
        },
      );

      return task;
    },

    async flush({ timeoutMs = DEFAULT_FLUSH_MS } = {}): Promise<boolean> {
      checkTimeout(timeoutMs);

      const lostBefore = countLost();
      let isLate = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<false>((resolve) => {
        timer = setTimeout(() => {
          isLate = true;
          resolve(false);
        }, timeoutMs);
      });
      const settle = async (): Promise<true> => {
        // A callback that payload-hooks has scheduled, but not started, counts too.
        await setImmediate();

        while (
          !isLate &&
          !(batcher.isIdle && lane.isIdle && openSends.size === 0)
        ) {
          await batcher.idle();
          await lane.idle();
          await Promise.allSettled(openSends);
        }

        return true;
      };
      let isSettled: boolean;

      try {
        isSettled = await Promise.race([settle(), deadline]);
      } finally {
        clearTimeout(timer);
      }

      if (!isSettled) {
        log.warn(
          { event: "revalidate.flush.timeout", outcome: "timeout" },
          "revalidate.flush.timeout",
        );
        // The caller has waited as long as it can, so what still waits must not hold the process for `retryForMs`.
        lane.letGo();

        return false;
      }

      return countLost() === lostBefore;
    },
  };
}

/**
 * Creates a Payload revalidator that normalizes, chunks, and POSTs cache invalidations.
 */
export function createRevalidator(options: RevalidatorOptions): Revalidator {
  if (options.enabled === false) {
    return createRevalidatorWith(options, async () => ({ status: "sent" }));
  }

  if (typeof options.url !== "string" || options.url.trim().length === 0) {
    throw new TypeError("payload-revalidate: url is required");
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  checkTimeout(timeoutMs);

  const log = (options.logger ?? logger).child({
    module: "payload-revalidate",
  });
  const transport = createSender({
    url: options.url,
    endpoint: options.endpoint ?? REVALIDATE_ENDPOINT,
    timeoutMs,
    secret: options.secret,
    logger: log,
  });

  return createRevalidatorWith(options, transport);
}
