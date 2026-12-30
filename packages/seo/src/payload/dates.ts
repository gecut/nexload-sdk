export type PublicationWriteKind = "draft-only" | "publish" | "public-update";

/** A date as ISO text, `null` for no value, or an unusable value as it is, for the date validation of Payload. */
function readDate(value: unknown): unknown {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }

  return value || null;
}

/**
 * Decides both public dates of a write. A stored date is never replaced, except that a publish moves
 * `contentUpdatedAt`. `incoming` holds only dates that the caller may set: the access of both fields drops the others.
 *
 * `wasPublic` says that the stored row was public before this write.
 *
 * A publish without a stored `contentUpdatedAt` is a first publish, for example of an imported draft. A document that
 * leaves publication always gets a `contentUpdatedAt`, so that its next publish is not taken for a first one.
 */
export function resolvePublicDates(input: {
  kind: PublicationWriteKind;
  wasPublic: boolean;
  stored: Record<string, unknown> | null;
  incoming: Record<string, unknown>;
  now: string;
}): { publishedAt: unknown; contentUpdatedAt: unknown } {
  const { kind, wasPublic, stored, incoming, now } = input;
  const isPublish = kind === "publish";
  const storedContentUpdatedAt = readDate(stored?.contentUpdatedAt);
  const givenContentUpdatedAt = readDate(incoming.contentUpdatedAt);

  const publishedAt =
    readDate(stored?.publishedAt) ??
    readDate(incoming.publishedAt) ??
    (wasPublic ? readDate(stored?.createdAt) : null) ??
    (isPublish ? now : null);

  const contentUpdatedAt = isPublish
    ? storedContentUpdatedAt
      ? now
      : (givenContentUpdatedAt ?? publishedAt)
    : (storedContentUpdatedAt ?? givenContentUpdatedAt);

  return { publishedAt, contentUpdatedAt };
}
