import type { FieldHook, FieldHookArgs, TextField } from "payload";

import { inLocale, isLocaleMap } from "../internal/in-locale.js";
import { formatSlugHook, type SlugHookOptions } from "./format-slug.js";
import { releaseSlugs, type SlugOwner } from "./held-slugs.js";
import { findFreeSlug, needsSlugLookup } from "./unique-slug.js";

type Options = SlugHookOptions & { unique: boolean, localized: boolean };

const documentId = (args: FieldHookArgs): string | number | undefined => args.originalDoc?.id ?? (args as { id?: string | number }).id;

/** The document, or for a new one the data of its save, which stays the same object until the document is stored. */
function ownerOf (args: FieldHookArgs): SlugOwner {
  const id = documentId(args);

  return id === undefined || id === null ? args.data : String(id);
}

/**
 * Payload would add " - Copy" to a unique text, which is no slug. The save of the copy finds a free slug instead. It does
 * not look one up for a slug in a group or a row, so that one gets its suffix here.
 */
const copySlug: FieldHook = ({ path, value }) =>
  path.length > 1 && typeof value === "string" && value ? `${value}-${crypto.randomUUID().slice(0, 8)}` : value;

/** The hooks that build the slug of a document and keep it unique. */
export function slugHooks ({ unique, localized, ...options }: Options): NonNullable<TextField["hooks"]> {
  const { name, lockName } = options;
  const format = formatSlugHook(options);
  /** The slug and its lock, which can stand in a group. */
  const own = [{ name, localized }, { name: lockName, localized }];
  const isIndexed = ({ collection, path, req }: FieldHookArgs) =>
    Boolean(req?.payload && collection?.slug) && (!path || (Array.isArray(path) ? path.length === 1 && path[0] === name : path === name));

  /** The slug, or a free one when another document could hold it. */
  const settle = async (slug: unknown, args: FieldHookArgs, owner: SlugOwner, locale?: string): Promise<unknown> => {
    const { collection, data, operation, originalDoc, req } = args;

    if (!unique || typeof slug !== "string" || !slug || !collection || !isIndexed(args)) return slug;
    // A hook that somebody calls by hand may hold a request without these. They are about the document in the address of
    // the request, and a hook can save another one in the same request.
    const { query, routeParams }: Partial<typeof req> = req;
    const isRequested = routeParams?.collection === collection.slug && String(routeParams.id) === String(originalDoc?.id);
    const mayBeTaken = needsSlugLookup({
      base: slug,
      storedSlug: originalDoc?.[name],
      operation,
      storedStatus: originalDoc?._status,
      nextStatus: data?._status,
      draftRequested: isRequested && String(query?.draft) === "true",
    });

    return mayBeTaken
      ? findFreeSlug({ base: slug, name, collection: collection.slug, id: documentId(args), owner, req, locale: localized ? locale : undefined })
      : slug;
  };

  /** The arguments that a save in this one locale would have. */
  const inOneLocale = (args: FieldHookArgs, locale: string): FieldHookArgs => {
    const { collection, global, data, originalDoc, siblingData, previousSiblingDoc, value } = args;
    const fields = (collection ?? global)?.flattenedFields ?? [];

    return {
      ...args,
      data: inLocale(data, fields, locale),
      originalDoc: inLocale(originalDoc, fields, locale),
      siblingData: inLocale(siblingData, own, locale),
      previousSiblingDoc: inLocale(previousSiblingDoc, own, locale),
      value: inLocale<Record<string, unknown>>({ [name]: value }, own, locale)[name],
    };
  };

  const build: FieldHook = async (args) => {
    const { req } = args;
    const owner = ownerOf(args);
    const localization = req?.locale === "all" && req.payload.config.localization;

    if (!localization) return settle(await format(args), args, owner, req?.locale ?? undefined);
    const { defaultLocale, localeCodes } = localization;

    if (localized) {
      const slugs: Record<string, unknown> = {};

      for (const locale of localeCodes) {
        const save = inOneLocale(args, locale);
        const slug = await settle(await format(save), save, owner, locale);

        if (slug !== undefined) slugs[locale] = slug;
      }

      return slugs;
    }
    // One slug for all locales comes from the default one, or else from the first that gives a slug.
    for (const locale of [defaultLocale, ...localeCodes]) {
      const save = inOneLocale(args, locale);
      const slug = await format(save);

      if (slug) return settle(slug, save, owner);
    }

    return format(inOneLocale(args, defaultLocale));
  };

  /**
   * A save in one locale also writes the slugs of the others into the row: those of the latest version when it stores a
   * draft or restores a version, and those of the source when it stores a copy. Another document can hold them.
   */
  const settleOtherLocales: FieldHook = async (args) => {
    const { collection, operation, req, siblingDocWithLocales: stored } = args;
    const slugs: unknown = stored?.[name];

    if (!stored || !collection || !isLocaleMap(slugs) || req.locale === "all" || !isIndexed(args)) return undefined;
    const owner = ownerOf(args);
    const free: Record<string, unknown> = { ...slugs };
    // A restored version brings slugs that the document may have given up since.
    const isRestored = Boolean((req.context as Record<string, unknown> | undefined)?.isRestoringVersion);

    for (const [locale, slug] of Object.entries(slugs)) {
      if (locale === req.locale || !slug) continue;
      const document = inLocale(stored, collection.flattenedFields, locale);
      // As in the locale of the request, the slug of a copy comes from its source.
      const wanted = operation === "create" ? await format({ ...args, data: document, siblingData: {}, originalDoc: undefined, value: slug }) : slug;
      const original = { ...document, id: documentId(args), ...(isRestored ? { [name]: undefined } : {}) };

      free[locale] = await settle(wanted, { ...args, originalDoc: original }, owner, locale);
    }
    // Payload reads the locales that the save does not hold from here, after the hooks.
    stored[name] = free;

    return undefined;
  };

  const release: FieldHook = async (args) => {
    await releaseSlugs(args.req, [String(args.originalDoc?.id), args.data]);

    return undefined;
  };

  return {
    beforeValidate: [build],
    ...(unique ? { ...(localized ? { beforeChange: [settleOtherLocales] } : {}), afterChange: [release], beforeDuplicate: [copySlug] } : {}),
  };
}
