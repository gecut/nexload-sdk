import type { DateField, Field, RowField, TextField } from "payload";

import { TEHRAN_TIME_ZONE, toValidDate } from "@nexload-sdk/persian/date";

import type { JalaliDateDisplayOptions, JalaliDateValue } from "./format-date.js";
import type { JalaliPickerAppearance } from "./picker-types.js";

import { t } from "../i18n/messages.js";
import { convertEntry } from "../internal/convert-entry.js";
import { assertProtected } from "../internal/protect.js";
import { refuseEntry } from "../internal/refuse-entry.js";
import { resolveBound, toStorableDate } from "./date-text.js";
import { formatJalaliDate } from "./format-date.js";
import { toStoredJalaliInstant } from "./stored-instant.js";

export type { JalaliDateDisplayOptions, JalaliDateValue } from "./format-date.js";
export type { JalaliPickerAppearance } from "./picker-types.js";
export type JalaliDateFieldOptions = {
  name: string
  pickerAppearance?: JalaliPickerAppearance
  display?: JalaliDateDisplayOptions
  timeZone?: string
  /**
   * The first allowed date, as Gregorian text (`2025-09-24`, `2025-09-24T10:00`, also with an offset) or Jalali text (`1404/07/02`, `1404-07-02`).
   * Without a time it allows the whole day, or the whole month for `monthOnly`. A Jalali date with a time needs slashes:
   * `1404/07/02 10:00`. The factory throws for any other text.
   */
  min?: string
  /** The last allowed date, read like `min`. */
  max?: string
  /** Jalali years after the current one that the Admin calendar offers. Default `0`. Typed dates are not limited. */
  calendarYearsAhead?: number
  label?: { fa: string, en: string }
  required?: boolean
  overrides?: Partial<DateField>
};
export type JalaliTimestampsOptions = {
  createdAt?: boolean
  updatedAt?: boolean
  display?: JalaliDateDisplayOptions
  overrides?: { createdAt?: Partial<TextField>, updatedAt?: Partial<TextField> }
};

export function jalaliDateField (options: JalaliDateFieldOptions): DateField {
  const overrides = options.overrides ?? {};

  assertProtected(overrides, options.name, "date", "Jalali date field");
  const appearance = options.pickerAppearance ?? "dayOnly";
  const timeZone = options.timeZone ?? TEHRAN_TIME_ZONE;
  const required = options.required ?? overrides.required;
  const min = options.min === undefined ? undefined : resolveBound(options.min, "start", appearance, timeZone);
  const max = options.max === undefined ? undefined : resolveBound(options.max, "end", appearance, timeZone);

  if (min === null || max === null || (min && max && min > max)) {
    throw new Error("Invalid Jalali date bounds.");
  }

  const { calendarYearsAhead, } = options;

  if (calendarYearsAhead !== undefined && (!Number.isSafeInteger(calendarYearsAhead) || calendarYearsAhead < 0)) {
    throw new Error("calendarYearsAhead must be a non-negative integer.");
  }

  const display = {
    digits: "persian" as const,
    dateStyle: "medium" as const,
    ...(
      appearance === "dayAndTime" || appearance === "timeOnly"
        ? { timeStyle: "short" as const, }
        : {}
    ),
    timeZone,
    ...options.display,
  };

  return {
    ...overrides,
    name: options.name,
    type: "date",
    label: overrides.label ?? options.label,
    required,
    validate: (value, args) => {
      const language = args?.req?.i18n?.language;
      const candidate = value === undefined ? args.previousValue : value;

      if (candidate == null || (typeof candidate === "string" && candidate === "")) {
        if (args.required ?? required) return t(language, "required");
      } else {
        const instant = toValidDate(toStorableDate(candidate, appearance, timeZone) as JalaliDateValue);

        if (!instant) return t(language, "date.invalid");
        if (min && instant < min) return t(language, "date.min");
        if (max && instant > max) return t(language, "date.max");
      }

      return overrides.validate?.(value, args) ?? true;
    },
    hooks: {
      ...overrides.hooks,
      beforeValidate: [
        ...(overrides.hooks?.beforeValidate ?? []),
        (args) => convertEntry(args, (value) => {
          if (value === undefined || value === null) return value;
          if (typeof value === "string" && !value.trim()) return null;

          // One stored date that cannot be read makes the whole collection unreadable.
          return toStorableDate(value, appearance, timeZone) ?? refuseEntry(args, "date.invalid");
        })
      ],
    },
    admin: {
      ...overrides.admin,
      date: { ...overrides.admin?.date, pickerAppearance: appearance, },
      components: {
        ...overrides.admin?.components,
        Field: {
          path: "@nexload-sdk/payload-fields/admin/jalali-date-field#JalaliDateFieldComponent",
          clientProps: {
            appearance,
            display,
            timeZone,
            ...(calendarYearsAhead === undefined ? {} : { calendarYearsAhead, }),
            ...(min ? { min: min.toISOString(), } : {}),
            ...(max ? { max: max.toISOString(), } : {}),
          },
        },
        Cell: { path: "@nexload-sdk/payload-fields/admin/jalali-date-cell#JalaliDateCell", clientProps: { display, }, },
      },
    },
    custom: { ...overrides.custom, nexload: { ...(overrides.custom?.nexload as object), jalaliDate: { appearance, display, timeZone, }, }, },
  } as DateField;
}

export function jalaliDateRangeField (options: {
  start?: string
  end?: string
  pickerAppearance?: JalaliPickerAppearance
  timeZone?: string
  calendarYearsAhead?: number
  required?: boolean
  labels?: { start?: { fa: string, en: string }, end?: { fa: string, en: string } }
} = {}): RowField {
  const {
    start = "startsAt", end = "endsAt", pickerAppearance = "dayOnly", timeZone = TEHRAN_TIME_ZONE, calendarYearsAhead, required, labels,
  } = options;
  const shared = { pickerAppearance, timeZone, calendarYearsAhead, required, };
  const instantOf = (value: unknown) => toValidDate(toStorableDate(value, pickerAppearance, timeZone) as JalaliDateValue);

  return {
    type: "row",
    fields: [
      jalaliDateField({ ...shared, name: start, label: labels?.start ?? { fa: t("fa", "dateRange.start"), en: t("en", "dateRange.start"), }, }),
      jalaliDateField({
        ...shared,
        name: end,
        label: labels?.end ?? { fa: t("fa", "dateRange.end"), en: t("en", "dateRange.end"), },
        overrides: {
          validate: (value, args) => {
            const siblings = args.siblingData as Record<string, unknown> | undefined;
            const startDate = instantOf(siblings?.[start]);
            const endDate = instantOf(value === undefined ? args.previousValue : value);

            return startDate && endDate && endDate < startDate ? t(args?.req?.i18n?.language, "dateRange.order") : true;
          },
        },
      })
    ],
  };
}

export function withJalaliTimestamps<T extends Field[]> (
  fields: T, options: JalaliTimestampsOptions = {}
): Field[] {
  const output = [...fields];
  const add = (
    name: "createdAtJalali" | "updatedAtJalali", source: "createdAt" | "updatedAt", override?: Partial<TextField>
  ) => {
    if (output.some((field) => "name" in field && field.name === name)) throw new Error(`Duplicate Jalali timestamp field: ${name}`);
    output.push({
      ...override,
      name,
      type: "text",
      virtual: true,
      admin: { ...override?.admin, readOnly: true, },
      hooks: {
        ...override?.hooks, afterRead: [
          ...(override?.hooks?.afterRead ?? []),
          ({ siblingData = {}, }) => formatJalaliDate(
            siblingData[source] as JalaliDateValue, options.display
          )
        ],
      },
    } as TextField);
  };

  if (options.createdAt !== false) add(
    "createdAtJalali", "createdAt", options.overrides?.createdAt
  );
  if (options.updatedAt !== false) add(
    "updatedAtJalali", "updatedAt", options.overrides?.updatedAt
  );

  return output;
}

export { formatJalaliDate, toStoredJalaliInstant };
