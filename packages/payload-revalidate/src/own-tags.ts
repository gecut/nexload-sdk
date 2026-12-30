import type { StoredSlugs } from "./lookups.js";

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

function isLocaleMap(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * True when the document was public under a slug that it does not have now. An object holds one slug
 * for each locale, and one of them is enough. A first slug, also of one locale, replaces no page.
 */
function isRenamed(slug: unknown, current: unknown): boolean {
  if (isLocaleMap(slug)) {
    const now = isLocaleMap(current) ? current : {};

    return Object.entries(slug).some(([locale, value]) =>
      isRenamed(value, now[locale]),
    );
  }

  return slug != null && slug !== "" && slug !== current;
}

/**
 * Gives the names whose tags must expire: the slug of a removed global, and the `id` and `slug` under
 * which a removed or renamed document was public. After a rename the page of the old slug is gone like
 * a removed document, and its tags can hold only the `id`. With `locale: "all"` a localized slug is an
 * object with a value for each locale: it is compared, and it gives no name.
 *
 * `slugs` has the slugs of all locales when the write can change the ones of other locales than the
 * request. The snapshots do not show those. Such a rename gives the `id`.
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
  slugs?: StoredSlugs;
  globalSlug?: string;
}): (string | number)[] {
  const { snapshots, doc, removed, slugs, globalSlug } = input;

  if (globalSlug !== undefined) {
    return removed ? [globalSlug] : [];
  }

  const names = snapshots
    .filter(({ slug }) => removed || isRenamed(slug, doc.slug))
    .flatMap(({ id, slug }) => [id, slug]);

  if (slugs && isRenamed(slugs.previous, slugs.current)) {
    names.push(doc.id);
  }

  return names.filter(isName);
}
