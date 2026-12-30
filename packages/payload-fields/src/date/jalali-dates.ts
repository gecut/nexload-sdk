import type { Block, CollectionConfig, DateField, Field, FieldHook } from "payload";

import { TEHRAN_TIME_ZONE } from "@nexload-sdk/persian/date";

import type { JalaliDateDisplayOptions } from "./format-date.js";
import type { JalaliPickerAppearance } from "./picker-types.js";

import { convertEntry } from "../internal/convert-entry.js";
import { refuseEntry } from "../internal/refuse-entry.js";
import { plainDateText, toStorableDate } from "./date-text.js";

export type JalaliDatesOptions = {
  timeZone?: string
  display?: JalaliDateDisplayOptions
  /** Called for each date field. `false` leaves the field as it is; an object changes this one field. */
  field?: (field: DateField) => false | undefined | { display?: JalaliDateDisplayOptions, pickerAppearance?: JalaliPickerAppearance }
};

type ComponentOptions = {
  name: string
  appearance: JalaliPickerAppearance
  display: JalaliDateDisplayOptions
  timeZone: string
  calendarYearsAhead?: number
  /** ISO text of the first and the last day that the calendar of the field offers. */
  min?: string
  max?: string
};

const ADMIN = "@nexload-sdk/payload-fields/admin";
/** The calendar of Payload has no last year. This one needs an end for its list of years. */
const CALENDAR_YEARS_AHEAD = 10;
/** The names in the order in which Payload adds them to a collection. */
export const TIMESTAMPS = ["updatedAt", "createdAt", "deletedAt"] as const;

/** How a cell and a locked field show the date. */
export function dateDisplay (
  appearance: JalaliPickerAppearance, timeZone: string, ...own: Array<JalaliDateDisplayOptions | undefined>
): JalaliDateDisplayOptions {
  const hasTime = appearance === "dayAndTime" || appearance === "timeOnly";

  return Object.assign({ digits: "persian", dateStyle: "medium", ...(hasTime ? { timeStyle: "short", } : {}), timeZone, }, ...own) as JalaliDateDisplayOptions;
}

/** The `admin.components` of a Jalali date. A time alone has no list filter, because each value holds a day as well. */
export function dateComponents ({ name, appearance, display, timeZone, calendarYearsAhead, min, max, }: ComponentOptions) {
  const shared = { appearance, display, timeZone, ...(calendarYearsAhead === undefined ? {} : { calendarYearsAhead, }), };

  return {
    Field: {
      path: `${ADMIN}/jalali-date-field#JalaliDateFieldComponent`,
      clientProps: { ...shared, ...(min ? { min, } : {}), ...(max ? { max, } : {}), },
    },
    Cell: { path: `${ADMIN}/jalali-date-cell#JalaliDateCell`, clientProps: { display, }, },
    ...(appearance === "timeOnly" ? {} : { Filter: { path: `${ADMIN}/jalali-date-filter#JalaliDateFilter`, clientProps: { name, ...shared, }, }, }),
  };
}

/** A `beforeValidate` hook that stores date text in the time zone of the field and refuses text that is no date. */
export function storeDateText (appearance: JalaliPickerAppearance, timeZone: string): FieldHook {
  return (args) => convertEntry(args, (value) => {
    if (value === undefined || value === null) return value;
    if (typeof value === "string" && !plainDateText(value)) return null;

    // One stored date that cannot be read makes the whole collection unreadable.
    return toStorableDate(value, appearance, timeZone) ?? refuseEntry(args, "date.invalid");
  });
}

function isoText (date: unknown): string | undefined {
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
}

function convertDate (field: DateField, options: JalaliDatesOptions, fallback: JalaliPickerAppearance): DateField {
  const nexload = field.custom?.nexload as Record<string, unknown> | undefined;

  // A date with a time zone of its own stores the zone beside it, which the Jalali input does not know.
  if (nexload?.jalaliDate || field.timezone) return field;
  const own = options.field?.(field);

  if (own === false) return field;
  const { timeZone = TEHRAN_TIME_ZONE, } = options;
  const picker = field.admin?.date;
  const appearance = own?.pickerAppearance ?? (picker?.pickerAppearance === "default" ? undefined : picker?.pickerAppearance) ?? fallback;
  const display = dateDisplay(appearance, timeZone, options.display, own?.display);
  const components = dateComponents({
    name: field.name,
    appearance,
    display,
    timeZone,
    calendarYearsAhead: CALENDAR_YEARS_AHEAD,
    min: picker && "minDate" in picker ? isoText(picker.minDate) : undefined,
    max: picker && "maxDate" in picker ? isoText(picker.maxDate) : undefined,
  });
  const host: Record<string, unknown> = field.admin?.components ?? {};
  const hostComponents = Object.fromEntries(Object.entries(host).filter(([, component]) => component !== undefined));

  return {
    ...field,
    admin: {
      ...field.admin,
      // Payload reads here whether a filter with a day means the whole day.
      ...(own?.pickerAppearance ? { date: { ...picker, pickerAppearance: appearance, } as NonNullable<DateField["admin"]>["date"], } : {}),
      components: { ...components, ...hostComponents, },
    },
    hooks: { ...field.hooks, beforeValidate: [...(field.hooks?.beforeValidate ?? []), storeDateText(appearance, timeZone)], },
    custom: { ...field.custom, nexload: { ...nexload, jalaliDate: { appearance, display, timeZone, }, }, },
  };
}

/** Converts the dates of field lists. The result shares a list or a container without a date with its input. */
export function createDateWalker (options: JalaliDatesOptions) {
  // A block can stand in many places, also in itself. It stays one object, so that Payload prepares it once.
  const blocks = new Map<Block, Block>();

  const convertBlock = (block: Block): Block => {
    let converted = blocks.get(block);

    if (!converted) {
      converted = { ...block, };
      blocks.set(block, converted);
      converted.fields = convertFields(block.fields);
    }

    return converted;
  };

  const convertField = (field: Field, moments: readonly string[]): Field => {
    if (field.type === "date") return convertDate(field, options, moments.includes(field.name) ? "dayAndTime" : "dayOnly");
    if (field.type === "blocks") {
      return {
        ...field,
        blocks: field.blocks.map(convertBlock),
        ...(field.blockReferences ? { blockReferences: field.blockReferences.map((block) => typeof block === "string" ? block : convertBlock(block)), } : {}),
      };
    }
    if (field.type === "tabs") {
      const tabs = shareUnchanged(field.tabs, (tab) => {
        const fields = convertFields(tab.fields);

        return fields === tab.fields ? tab : { ...tab, fields, };
      });

      return tabs === field.tabs ? field : { ...field, tabs, };
    }
    if (field.type === "group" || field.type === "array" || field.type === "row" || field.type === "collapsible") {
      const fields = convertFields(field.fields);

      return fields === field.fields ? field : { ...field, fields, } as Field;
    }

    return field;
  };

  /** `moments` names the dates of this list that hold a time when their config does not say so. */
  const convertFields = (fields: Field[], moments: readonly string[] = []): Field[] =>
    shareUnchanged(fields, (field) => convertField(field, moments));

  return { fields: convertFields, block: convertBlock, };
}

function shareUnchanged<T> (list: T[], convert: (item: T) => T): T[] {
  const converted = list.map(convert);

  return converted.some((item, index) => item !== list[index]) ? converted : list;
}

/** Whether the data of this list has the name. The fields of a container without a name lie next to it. */
function holdsName (fields: Field[], name: string): boolean {
  return fields.some((field) => {
    if ("name" in field && field.name) return field.name === name;
    if (field.type === "tabs") return field.tabs.some((tab) => "name" in tab && tab.name ? tab.name === name : holdsName(tab.fields, name));

    return "fields" in field && holdsName(field.fields, name);
  });
}

/**
 * Payload adds the timestamps after the plugins, so they are declared here in its own words and order. Any difference
 * would be a migration. A name that the collection uses inside an unnamed container is left to Payload.
 */
export function declareTimestamps ({ fields, trash, }: CollectionConfig): Field[] {
  const missing = TIMESTAMPS.filter((name) => (name !== "deletedAt" || trash) && !holdsName(fields, name));

  return [
    ...fields,
    ...missing.map((name): DateField => ({
      name,
      type: "date",
      admin: { disableBulkEdit: true, hidden: true, },
      index: true,
      label: ({ t, }) => t(`general:${name}`),
    }))
  ];
}

/**
 * Gives existing date fields the Jalali input, cell and list filter, at every depth, and stores date text like
 * `jalaliDateField`. A component of the field stays. Fields of the factories, fields with `timezone` and those for which
 * `options.field` returns `false` do not change, and neither does the given config.
 */
export function withJalaliDates (fields: Field[], options: JalaliDatesOptions = {}): Field[] {
  return createDateWalker(options).fields(fields);
}
