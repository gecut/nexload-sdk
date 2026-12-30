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

import type { Logger } from "@nexload-sdk/logger";

/** A dynamic route pattern such as `/shop/[slug]` needs a `type`: Next.js ignores it without one. */
export type PathTarget = string | { path: string; type?: "layout" | "page" };

export type WirePath = { path: string; type?: "layout" | "page" };

export type Targets = {
  tags?: string[];
  paths?: PathTarget[];
  /** Tags to expire at once. They need not be in `tags`. */
  expire?: string[];
};

export type WireBatch = {
  tags: string[];
  paths: WirePath[];
  /** Tags to expire at once; each is also in `tags`. Absent when empty. */
  expire?: string[];
};

export type Ctx<D> = {
  /**
   * The public document. A relation in it can be an ID or a document, because it has the depth of the caller, and
   * `select` of the caller can leave out fields: put the ones that a rule reads in `forceSelect`.
   */
  doc: D;
  /** The document before the write. Its relations are IDs. */
  previousDoc?: D;
  locale: TypedLocale | null;
  locales: TypedLocale[];
  operation: "create" | "update" | "delete";
  /** True when no version of the document is public after this write. */
  removed: boolean;
  req: PayloadRequest;
};

export type Rules<D> = {
  tags?: string[] | ((ctx: Ctx<D>) => string[]);
  paths?: PathTarget[] | ((ctx: Ctx<D>) => PathTarget[]);
  /**
   * More tags to expire at once. The tags that name the `id` or `slug` of a removed document, or the
   * `id` or old slug of a renamed one, expire without this rule.
   */
  expire?: string[] | ((ctx: Ctx<D>) => string[]);
  isPublic?: (doc: D) => boolean;
};

export type RevalidatorOptions = {
  url: string | undefined;
  secret?: string | undefined;
  enabled?: boolean;
  logger?: Logger;
  endpoint?: string;
  timeoutMs?: number;
  /** How many times a failed request is sent again, when the error is temporary. Default: `2`. */
  retries?: number;
  /**
   * How long hooks and `enqueue()` keep trying to deliver, in milliseconds, after `retries` are used
   * up. `send()` does not use it, because its caller waits. Default: `60_000`.
   */
  retryForMs?: number;
};

export type BatchMeta = {
  collection?: string;
  global?: string;
  id?: string | number;
};

/** `retry` means that the error is temporary. The caller decides if it sends the batch again. */
export type SendOutcome =
  { status: "sent" } | { status: "retry" | "failed"; error: unknown };

export type SendContext = {
  attempt: number;
  /** Tells if the caller will send the batch again after a temporary error. */
  canRetry: () => boolean;
};

/** What the log entries of one request tell about its targets. */
export type RequestMeta = BatchMeta & {
  /** The trace IDs of all its changes, when there are several. */
  traceIds?: string[];
};

/** Sends one request. */
export type Transport = (
  batch: WireBatch,
  meta: RequestMeta,
  context: SendContext,
) => Promise<SendOutcome>;

export type Revalidator = {
  hooks<S extends CollectionSlug>(
    slug: S,
    rules: Rules<DataFromCollectionSlug<S>>,
  ): {
    afterChange: CollectionAfterChangeHook[];
    afterDelete: CollectionAfterDeleteHook[];
  };
  globalHooks<S extends GlobalSlug>(
    slug: S,
    rules: Rules<DataFromGlobalSlug<S>>,
  ): {
    afterChange: GlobalAfterChangeHook[];
  };
  /**
   * Adds targets to the batch of the current transaction, for example after a raw SQL write. Returns
   * at once and never throws. Invalid targets are dropped with a warning. Does nothing when
   * `req.context.skipRevalidate` is `true`. Without `afterCommitPlugin()` pass the request that
   * commits the transaction, and commit within 5 seconds.
   */
  enqueue(req: PayloadRequest, targets: Targets): void;
  send(targets: Targets): Promise<void>;
  /**
   * Waits until all is delivered, `timeoutMs` at most (default: `5_000`). Resolves to `true` when
   * nothing waits and nothing was given up meanwhile, and to `false` otherwise.
   *
   * Without this call a process stays alive while the targets of a change wait for their next attempt. After a `flush()` that
   * reached `timeoutMs` this wait no longer holds it, so it can end, and what still waits is lost with it. A request without
   * an answer holds it for at most the `timeoutMs` of the revalidator. In a process that goes on the attempts go on too, and
   * the next change keeps the process alive again. A change that was made before, in a transaction that ends later, does not.
   */
  flush(options?: { timeoutMs?: number }): Promise<boolean>;
};
