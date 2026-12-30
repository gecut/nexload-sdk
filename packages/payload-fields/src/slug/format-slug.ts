import type { FieldHook } from "payload";

import { slugify } from "@nexload-sdk/persian/text";

/**
 * Whether a locked slug follows a new source. A function is asked with the document as it was before the save. A document
 * without a slug builds one in any case.
 */
export type SlugFollowRule = boolean | ((storedDocument: Record<string, unknown>) => boolean);

export type SlugHookOptions = {
  name: string
  lockName: string
  source: string
  regenerateOnSourceChange: SlugFollowRule
};

function getPath (
  value: unknown, path: string
): unknown {
  return path.split(".").reduce<unknown>(
    (
      current, key
    ) => {
      if (current && typeof current === "object") return (current as Record<string, unknown>)[key];

      return undefined;
    }, value
  );
}

function hasPath (
  value: unknown, path: string
): boolean {
  return path.split(".").every((key) => {
    if (!value || typeof value !== "object" || !(key in value)) return false;
    value = (value as Record<string, unknown>)[key];

    return true;
  });
}

function followsSource (rule: SlugFollowRule, storedDocument: Record<string, unknown> = {}): boolean {
  return typeof rule === "function" ? rule(storedDocument) : rule;
}

export const formatSlug: (value: string) => string = slugify;

/** The slug of a text, or `null` when the text has no letter and no digit. An empty slug would be taken after one document. */
const slugOrNull = (value: string): string | null => formatSlug(value) || null;

/** Gives the slug to store. It is never an empty text: a source or an entry that gives no slug is stored as `null`. */
export const formatSlugHook = (options: SlugHookOptions): FieldHook => ({
  data,
  operation,
  originalDoc,
  siblingData,
  previousSiblingDoc,
  value,
}) => {
  // On a create the stored document can only be the source of a copy, and its lock is not the lock of the new one.
  const storedSibling = operation === "update" ? previousSiblingDoc ?? originalDoc : undefined;
  const lock = siblingData?.[options.lockName] ?? data?.[options.lockName] ?? storedSibling?.[options.lockName];
  const previousSlug = previousSiblingDoc?.[options.name] ?? originalDoc?.[options.name];
  const sourceChanged = hasPath(
    data, options.source
  )
  && getPath(
    data, options.source
  ) !== getPath(
    originalDoc, options.source
  );
  const source = hasPath(
    data, options.source
  )
    ? getPath(
      data, options.source
    )
    : getPath(
      originalDoc, options.source
    );

  const lockedSource = lock !== false && typeof source === "string" ? source.trim() : "";
  const sourceSlug = slugOrNull(lockedSource);

  // Without a stored slug there is no link to protect, and the source can have come before this save.
  if (sourceSlug !== null && (operation === "create" || !previousSlug || (sourceChanged && followsSource(options.regenerateOnSourceChange, originalDoc)))) return sourceSlug;
  // A locked slug stays when its source did not change, may not be followed, or gives no slug.
  if (lock !== false && operation === "update" && previousSlug !== undefined) return previousSlug === "" ? null : previousSlug;
  if (typeof value === "string") return slugOrNull(value);

  return value === undefined && lockedSource && sourceSlug === null ? null : value;
};
