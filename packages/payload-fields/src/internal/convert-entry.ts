import type { FieldHookArgs } from "payload";

function isLocaleMap (value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

/** Converts the value of a `beforeValidate` hook. With `locale: "all"` a localized field holds one value for each locale. */
export async function convertEntry (args: FieldHookArgs, convert: (value: unknown, previousValue: unknown) => unknown): Promise<unknown> {
  const { field, previousValue, req, value, } = args;

  if (!isLocaleMap(value) || req.locale !== "all" || !("localized" in field) || !field.localized) return convert(value, previousValue);

  const previous = isLocaleMap(previousValue) ? previousValue : {};
  const entries = await Promise.all(Object.entries(value).map(async ([locale, entry]) => [locale, await convert(entry, previous[locale])] as const));

  return Object.fromEntries(entries);
}
