import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionAfterOperationHook,
  GlobalAfterChangeHook,
  Payload,
  PayloadRequest,
  Plugin,
} from "payload";

import type { Logger } from "@nexload-sdk/logger";

import logger from "@nexload-sdk/logger";

import type {
  AuditDocument,
  AuditEntry,
  AuditOperation,
  AuditUser,
} from "./audit-entries.js";

import { isAfterCommitInstalled, runAfterCommit } from "./after-commit.js";
import {
  buildChangeEntry,
  buildDeleteEntry,
  buildGlobalEntry,
  buildOperationEntry,
  isDraftSave,
} from "./audit-entries.js";

export type { AuditOperation } from "./audit-entries.js";

export type AuditPluginOptions = {
  collections?: "all" | string[];
  exclude?: string[];
  /** The globals whose updates are logged, when `operations` has `update`. Default: `"all"`. */
  globals?: "all" | string[] | false;
  operations?: AuditOperation[];
  /**
   * Leaves out updates that save a draft over a draft, such as autosaves. Default: `false`.
   *
   * A new document, a publish, a draft over a published document, a restored version and a move into or out of the trash
   * are still logged. An unpublish that follows draft saves is left out too, because Payload gives its hooks the same
   * arguments. So is the first draft of a global that was never saved, which Payload reads as a draft.
   */
  skipDrafts?: boolean;
  logger?: Pick<Logger, "info">;
};

export const AUDIT_PLUGIN_ORDER = 1000;

type AuditLogger = Pick<Logger, "info">;
type ConfigCollection = NonNullable<Parameters<Plugin>[0]["collections"]>[number];
type ConfigGlobal = NonNullable<Parameters<Plugin>[0]["globals"]>[number];

const DEFAULT_OPERATIONS: AuditOperation[] = ["create", "update", "delete", "auth"];

function validateSlugs(
  kind: "collection" | "global",
  entities: { slug: string }[] = [],
  requested: string[] = [],
): void {
  const slugs = new Set(entities.map(({ slug }) => slug));

  for (const slug of requested) {
    if (!slugs.has(slug)) {
      throw new Error(`auditPlugin: unknown ${kind} "${slug}"`);
    }
  }
}

function isCollectionTargeted(
  collectionSlug: string,
  options: AuditPluginOptions,
): boolean {
  if (Array.isArray(options.collections) && !options.collections.includes(collectionSlug)) {
    return false;
  }
  if (options.exclude?.includes(collectionSlug)) {
    return false;
  }

  return true;
}

/** An application can call the hooks itself, without a request. */
function userOf(req: PayloadRequest | undefined): AuditUser | undefined {
  return req?.user;
}

/**
 * Logs what `build` gives after the transaction commits when `afterCommitPlugin()` is installed for the Payload
 * instance of the request, otherwise immediately. Each entry has its own symbol as key, so no entry replaces another
 * one of the same transaction, also not one of a second copy of this package.
 */
function logChange(
  log: AuditLogger,
  req: PayloadRequest | undefined,
  build: () => AuditEntry | undefined,
): void {
  try {
    const built = build();

    if (!built) return;

    const write = () => {
      log.info(built.entry, built.message);
    };
    const payload = req?.payload as Payload | undefined;

    if (req && payload && isAfterCommitInstalled(payload)) {
      runAfterCommit(req, Symbol("nexload-audit"), write);

      return;
    }

    write();
  } catch {
    // Logging must never break a Payload operation.
  }
}

function createAfterChangeHook(
  operations: AuditOperation[],
  skipDrafts: boolean,
  log: AuditLogger,
): CollectionAfterChangeHook {
  return (args) => {
    logChange(log, args.req, () => {
      const change = { ...args, user: userOf(args.req) };

      return operations.includes(args.operation) && !(skipDrafts && isDraftSave(change))
        ? buildChangeEntry(args.collection.slug, change)
        : undefined;
    });

    return args.doc;
  };
}

function createGlobalAfterChangeHook(
  skipDrafts: boolean,
  log: AuditLogger,
): GlobalAfterChangeHook {
  return (args) => {
    logChange(log, args.req, () => {
      const change = { ...args, operation: "update" as const, user: userOf(args.req) };

      return skipDrafts && isDraftSave(change)
        ? undefined
        : buildGlobalEntry(args.global.slug, change);
    });

    return args.doc;
  };
}

function createAfterDeleteHook(
  log: AuditLogger,
): CollectionAfterDeleteHook {
  return (args) => {
    logChange(log, args.req, () => {
      const doc = args.doc as AuditDocument | undefined;

      return buildDeleteEntry(args.collection.slug, doc?.id ?? args.id, userOf(args.req));
    });

    return args.doc;
  };
}

function createAfterOperationHook(
  operations: AuditOperation[],
  log: AuditLogger,
): CollectionAfterOperationHook {
  return (args) => {
    try {
      const built = buildOperationEntry(
        args.collection,
        args.operation,
        operations,
        args.result as Parameters<typeof buildOperationEntry>[3],
        userOf(args.req),
      );

      if (built) {
        log.info(built.entry, built.message);
      }
    } catch {
      // Logging must never break a Payload operation.
    }

    return args.result;
  };
}

function attachCollectionHooks(
  collection: ConfigCollection,
  operations: AuditOperation[],
  hooks: {
    afterChange: CollectionAfterChangeHook;
    afterDelete: CollectionAfterDeleteHook;
    afterOperation: CollectionAfterOperationHook;
  },
): ConfigCollection {
  const collectionHooks = { ...collection.hooks };

  if (operations.includes("create") || operations.includes("update")) {
    collectionHooks.afterChange = [...(collectionHooks.afterChange ?? []), hooks.afterChange];
  }
  if (operations.includes("delete")) {
    collectionHooks.afterDelete = [...(collectionHooks.afterDelete ?? []), hooks.afterDelete];
  }
  if (operations.includes("read") || (operations.includes("auth") && collection.auth)) {
    collectionHooks.afterOperation = [...(collectionHooks.afterOperation ?? []), hooks.afterOperation];
  }

  return { ...collection, hooks: collectionHooks };
}

function attachGlobalHook(global: ConfigGlobal, afterChange: GlobalAfterChangeHook): ConfigGlobal {
  return {
    ...global,
    hooks: { ...global.hooks, afterChange: [...(global.hooks?.afterChange ?? []), afterChange] },
  };
}

export function auditPlugin(options: AuditPluginOptions = {}): Plugin {
  const {
    collections = "all",
    exclude = [],
    globals = "all",
    operations = DEFAULT_OPERATIONS,
    skipDrafts = false,
  } = options;
  const log = options.logger ?? logger;

  const hookHandlers = {
    afterChange: createAfterChangeHook(operations, skipDrafts, log),
    afterDelete: createAfterDeleteHook(log),
    afterOperation: createAfterOperationHook(operations, log),
  };
  const globalAfterChange = createGlobalAfterChangeHook(skipDrafts, log);

  const isGlobalTargeted = (slug: string) =>
    operations.includes("update") && (Array.isArray(globals) ? globals.includes(slug) : globals === "all");

  const plugin: Plugin = (config) => {
    validateSlugs("collection", config.collections, [
      ...(Array.isArray(collections) ? collections : []),
      ...exclude,
    ]);
    validateSlugs("global", config.globals, Array.isArray(globals) ? globals : []);

    return {
      ...config,
      collections: config.collections?.map((collection) => {
        if (!isCollectionTargeted(collection.slug, options)) {
          return collection;
        }

        return attachCollectionHooks(collection, operations, hookHandlers);
      }),
      globals: config.globals?.map((global) =>
        isGlobalTargeted(global.slug) ? attachGlobalHook(global, globalAfterChange) : global,
      ),
    };
  };

  plugin.order = AUDIT_PLUGIN_ORDER;
  plugin.slug = "nexload-audit";

  return plugin;
}
