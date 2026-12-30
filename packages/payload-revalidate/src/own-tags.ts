const SEPARATORS = ":/._-";

function isBoundary(char: string | undefined): boolean {
  return char === undefined || SEPARATORS.includes(char);
}

/**
 * True when the tag holds the value between separators (`: / . _ -`) or at an end of the tag, so
 * `product:12` names `12` and `product:121` does not.
 *
 * A shared tag can match by accident: `tenant:1:catalog` names the document `1`, and `shop:products`
 * the slug `shop`. Such a tag expires with the document, so the next visitor of every page that has
 * it waits. The receiver also remembers it as expired, so a visitor waits again at each later change
 * of that tag, until 1,000 newer tags have expired or the process ends. A prebuilt page can even keep
 * its build content after an expiry, where `"max"` would show it once: see "Prebuilt pages" in the
 * README.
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
 *
 * A `doc` without a slug counts as renamed. When `select` leaves the slug out of the result, it often
 * leaves out `_status` and `deletedAt` too, so nothing here tells an edit of the title from a rename,
 * an unpublish or a trash. A tag that expires without need costs a wait; the other mistake keeps a
 * removed page public.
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
