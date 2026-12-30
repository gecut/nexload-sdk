import type { FlattenedField } from "payload";

/**
 * True for an object with values by locale. One key of a known locale is enough: a locale that was
 * removed from the config can still have a stored value.
 */
function isLocaleMap(
  value: unknown,
  localeCodes: readonly string[],
): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const keys = Object.keys(value);

  return keys.length === 0 || keys.some((key) => localeCodes.includes(key));
}

/**
 * Gives a copy of a raw all-locales document in which each localized top-level field has its value of
 * one locale, `undefined` when that locale has none. A value that is already flat stays, and so does a
 * localized field inside a group, an array or a block.
 */
export function flattenLocales<D extends Record<string, unknown>>(
  doc: D,
  fields: FlattenedField[],
  locale: string,
  localeCodes: readonly string[],
): D {
  const flat: Record<string, unknown> = { ...doc };

  for (const field of fields) {
    const value = flat[field.name];

    if ("localized" in field && field.localized && isLocaleMap(value, localeCodes)) {
      flat[field.name] = value[locale];
    }
  }

  return flat as D;
}
