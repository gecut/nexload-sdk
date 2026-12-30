import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionAfterReadHook,
  CollectionBeforeChangeHook
} from "payload";

import logger from "@nexload-sdk/logger";

type HookType = "beforeChange" | "afterChange" | "afterDelete" | "afterRead";

type HookReturnType<T extends HookType> = T extends "beforeChange"
  ? CollectionBeforeChangeHook
  : T extends "afterChange"
    ? CollectionAfterChangeHook
    : T extends "afterDelete"
      ? CollectionAfterDeleteHook
      : T extends "afterRead"
        ? CollectionAfterReadHook
        : never;

/** @deprecated Use auditPlugin instead. */
export const logOperation = <
  THookType extends HookType,
  TReturn extends HookReturnType<THookType>
>(
  hookType: THookType
): TReturn => {
  const hook: TReturn = ((args: Record<string, unknown>) => {
    const collection = args.collection as { slug?: string } | string | undefined;
    const collectionName = (typeof collection === "object" ? collection?.slug : collection) ?? "";

    logger.info(
      { collection: collectionName, }, hookType
    );

    // Payload uses the returned value as the document. Its `afterChange` hooks get the submitted data as well.
    return (hookType === "beforeChange" ? args.data : args.doc) ?? null;
  }) as unknown as TReturn;

  return hook;
};
