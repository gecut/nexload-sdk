import type { CheckboxField, FieldHook, TextField, TextFieldSingleValidation } from "payload";

import { text } from "payload/shared";

import { assertProtected } from "../internal/protect.js";
import { formatSlugHook, type SlugFollowRule } from "./format-slug.js";
import { findFreeSlug, needsSlugLookup } from "./unique-slug.js";

export type SlugFieldOptions = {
  unique?: boolean
  name?: string
  lockName?: string
  source?: string
  generator?: string
  regenerateOnSourceChange?: SlugFollowRule
  /** Texts of the one button in the Admin: `change` opens the slug, `generate` builds it from the source. */
  labels?: { change?: { fa: string, en: string }, generate?: { fa: string, en: string } }
  overrides?: { slug?: Partial<TextField>, lock?: Partial<CheckboxField> }
};

export type SlugFieldResult = readonly [TextField, CheckboxField];

export function slugField (options: SlugFieldOptions = {}): SlugFieldResult {
  const name = options.name ?? "slug";
  const lockName = options.lockName ?? `${name}Lock`;
  const source = options.source ?? "title";
  const localized = options.overrides?.slug?.localized === true;

  if (options.overrides?.lock?.localized !== undefined && options.overrides.lock.localized !== localized) throw new Error("Slug lock localization must match slug localization.");

  const slugOverrides = options.overrides?.slug ?? {};
  const lockOverrides = options.overrides?.lock ?? {};
  assertProtected(slugOverrides, name, "text", "Slug field");
  assertProtected(lockOverrides, lockName, "checkbox", "Slug lock");
  const consumerHooks = slugOverrides.hooks?.beforeValidate ?? [];
  const unique = options.unique ?? true;
  const format = formatSlugHook({ name, lockName, source, regenerateOnSourceChange: options.regenerateOnSourceChange ?? true });
  const normalize: FieldHook = async (args) => {
    const base = await format(args);

    if (!unique || typeof base !== "string" || !base || !args.req?.payload || !args.collection?.slug || (args.path && (Array.isArray(args.path) ? args.path.length !== 1 || args.path[0] !== name : args.path !== name))) return base;
    const { collection, data, operation, originalDoc, req } = args;
    // A hook that somebody calls by hand may hold a request without a query.
    const { query }: Partial<typeof req> = req;
    const mayBeTaken = needsSlugLookup({
      base,
      storedSlug: originalDoc?.[name],
      operation,
      storedStatus: originalDoc?._status,
      nextStatus: data?._status,
      draftRequested: String(query?.draft) === "true",
    });

    if (!mayBeTaken) return base;

    return findFreeSlug({ base, name, collection: collection.slug, id: originalDoc?.id ?? (args as typeof args & { id?: string | number }).id, req });
  };
  const consumerValidate = slugOverrides.validate;
  const validate: TextFieldSingleValidation = (value, args) => {
    const result = text(value, args);

    if (result !== true) return result;

    return consumerValidate ? (consumerValidate as TextFieldSingleValidation)(value, args) : true;
  };
  const slug: TextField = {
    ...slugOverrides,
    name,
    type: "text",
    index: unique ? true : slugOverrides.index,
    unique,
    validate,
    localized,
    admin: {
      ...slugOverrides.admin,
      position: slugOverrides.admin?.position ?? "sidebar",
      components: {
        ...slugOverrides.admin?.components,
        Field: {
          path: "@nexload-sdk/payload-fields/admin/slug-field#SlugFieldComponent",
          clientProps: { source, lockName, generator: options.generator, ...(options.labels ? { labels: options.labels, } : {}), },
        },
      },
    },
    custom: { ...slugOverrides.custom, nexload: { ...(slugOverrides.custom?.nexload as object), slug: { source, lockName, generator: options.generator, }, }, },
    hooks: {
      ...slugOverrides.hooks, beforeValidate: [
        ...consumerHooks,
        normalize
      ],
    },
  } as TextField;
  const lock: CheckboxField = {
    ...lockOverrides,
    name: lockName,
    type: "checkbox",
    localized,
    defaultValue: true,
    admin: { ...lockOverrides.admin, hidden: true, position: lockOverrides.admin?.position ?? "sidebar", },
  } as CheckboxField;

  return [
    slug,
    lock
  ];
}

export * from "./format-slug.js";
