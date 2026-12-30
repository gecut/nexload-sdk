const SEPARATORS = ":/._-";

function isBoundary(char: string | undefined): boolean {
  return char === undefined || SEPARATORS.includes(char);
}

/**
 * True when the tag holds the value between separators (`: / . _ -`) or at an end of the tag, so
 * `product:12` names `12` and `product:121` does not.
 *
 * A wrong match costs one visitor a wait for the new page, and nothing else.
 */
export function tagNames(tag: string, value: string | number): boolean {
  const name = String(value);

  if (name === "") {
    return false;
  }

  let start = tag.indexOf(name);

  while (start !== -1) {
    if (isBoundary(tag[start - 1]) && isBoundary(tag[start + name.length])) {
      return true;
    }

    start = tag.indexOf(name, start + 1);
  }

  return false;
}

function isName(value: unknown): value is string | number {
  return typeof value === "number" || (typeof value === "string" && value !== "");
}

/**
 * Gives the names under which a document was public and is not public any more: the `id` and `slug`
 * of a removed document, the slug of a removed global, and the old slug after a rename.
 */
export function goneNames(input: {
  snapshots: Record<string, unknown>[];
  doc: Record<string, unknown>;
  removed: boolean;
  globalSlug?: string;
}): (string | number)[] {
  const { snapshots, doc, removed, globalSlug } = input;

  if (globalSlug !== undefined) {
    return removed ? [globalSlug] : [];
  }

  if (removed) {
    return snapshots.flatMap(({ id, slug }) => [id, slug]).filter(isName);
  }

  return snapshots
    .map(({ slug }) => slug)
    .filter((slug) => slug !== doc.slug)
    .filter(isName);
}
