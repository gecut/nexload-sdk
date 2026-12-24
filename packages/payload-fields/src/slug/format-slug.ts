import type { FieldHook } from "payload";

import { slugify } from "@nexload-sdk/persian/text";

/** Whether a locked slug follows its source; a function is asked with the document as it was before the save. */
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

  if (lock !== false && typeof source === "string" && source.trim() && (operation === "create" || (sourceChanged && followsSource(options.regenerateOnSourceChange, originalDoc)))) {
    return formatSlug(source);
  }

  if (operation === "update" && lock !== false && sourceChanged && !source && previousSlug !== undefined) {
    return previousSlug;
  }

  if (lock !== false && operation === "update" && previousSlug !== undefined) return previousSlug;
  if (typeof value === "string") return formatSlug(value);

  return value;
};
