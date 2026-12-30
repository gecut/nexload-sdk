import type { CheckboxField, TextField, TextFieldSingleValidation } from "payload";

import { text } from "payload/shared";

import { assertProtected } from "../internal/protect.js";
import { type SlugFollowRule } from "./format-slug.js";
import { slugHooks } from "./slug-hooks.js";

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
  const unique = options.unique ?? true;
  const own = slugHooks({ name, lockName, source, regenerateOnSourceChange: options.regenerateOnSourceChange ?? true, unique, localized });
  const hooks = slugOverrides.hooks ?? {};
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
      ...hooks,
      beforeValidate: [...(hooks.beforeValidate ?? []), ...(own.beforeValidate ?? [])],
      beforeChange: [...(hooks.beforeChange ?? []), ...(own.beforeChange ?? [])],
      afterChange: [...(hooks.afterChange ?? []), ...(own.afterChange ?? [])],
      // Payload keeps only the answer of the last one.
      beforeDuplicate: hooks.beforeDuplicate?.length ? hooks.beforeDuplicate : own.beforeDuplicate,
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
