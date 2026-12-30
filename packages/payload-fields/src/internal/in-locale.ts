type NamedField = { name: string, type?: string, localized?: boolean, flattenedFields?: readonly NamedField[] };

/** An object that is no list and no date, such as the values that a localized field holds with `locale: "all"`. */
export function isLocaleMap (value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

/**
 * Data that holds every locale, as a request in this one locale sees it. A name without a value in the locale is left
 * out: it must not look like a value that somebody removed. Reads the groups and tabs too, but no rows.
 */
export function inLocale<T> (data: T, fields: readonly NamedField[], locale: string): T {
  if (!isLocaleMap(data)) return data;
  const own: Record<string, unknown> = { ...data, };

  for (const { name, type, localized, flattenedFields = [], } of fields) {
    let value = own[name];

    if (localized && isLocaleMap(value)) {
      if (!(locale in value)) {
        delete own[name];
        continue;
      }
      value = value[locale];
    }
    if (name in own) own[name] = type === "group" || type === "tab" ? inLocale(value, flattenedFields, locale) : value;
  }

  return own as T;
}
