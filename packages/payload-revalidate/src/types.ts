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
  doc: D;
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
   * More tags to expire at once. The tags that name a removed document, or the old slug after a
   * rename, expire without this rule.
   */
  expire?: string[] | ((ctx: Ctx<D>) => string[]);
  isPublic?: (doc: D) => boolean;
};

export type RevalidatorOptions = {
  url: string | undefined;
  secret?: string;
  enabled?: boolean;
  logger?: Logger;
  endpoint?: string;
  timeoutMs?: number;
  retries?: number;
};

export type BatchMeta = {
  collection?: string;
  global?: string;
  id?: string | number;
};

export type Transport = (batch: WireBatch, meta?: BatchMeta) => Promise<void>;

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
  send(targets: Targets): Promise<void>;
  flush(): Promise<void>;
};
