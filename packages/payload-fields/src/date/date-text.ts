import {
  formatJalaliPattern, jalaliMonthLength, jalaliToGregorian, parseJalaliDate, toJalali, toValidDate
} from "@nexload-sdk/persian/date";
import { toEnglishDigits } from "@nexload-sdk/persian/digits";
import { stripInvisible } from "@nexload-sdk/persian/text";

import type { JalaliDateValue } from "./format-date.js";
import type { JalaliPickerAppearance } from "./picker-types.js";

import { toStoredJalaliInstant } from "./stored-instant.js";

type JalaliDay = { year: number, month: number, day: number };

/** `absolute`: the text names its instant itself, with `Z` or an offset. Any other text is read in the time zone of the field. */
type DateText = { instant: Date, hasTime: boolean, absolute: boolean };

const JALALI_TEXT = /^(\d{4})([/-])(\d{1,2})\2(\d{1,2})(?:\s+(\d{1,2}:\d{2}))?$/;
const JALALI_YEAR = /^1[2-5]\d{2}/;
const ISO_IN_JALALI_YEAR = /^1[2-5]\d{2}-/;
const TIME_WITH_ZONE = /[T ].*(?:Z|[+-]\d{2}(?::?\d{2})?)$/;
const DATE_ONLY_LENGTH = "2025-09-24".length;

/** The text with ASCII digits and without the invisible marks that a copy from right-to-left text can hold. */
export const plainDateText = (text: string): string => toEnglishDigits(stripInvisible(text)).trim();

/** The text starts with a year that people write as a Jalali one: 1200 to 1599. */
export function startsWithJalaliYear (text: string): boolean {
  return JALALI_YEAR.test(plainDateText(text));
}

/**
 * Slashes are Jalali only, dashes are Jalali without a time and ISO with one.
 * Outside the Jalali years dashes are Gregorian and slashes are no date.
 */
function readDateText (value: string, timeZone: string): DateText | null {
  const text = plainDateText(value);
  const [, year, separator, month, day, time] = text.match(JALALI_TEXT) ?? [];

  if (year && startsWithJalaliYear(year) && (separator === "/" || !time)) {
    const instant = parseJalaliDate(`${year}/${month}/${day}`, { timeZone, time: time ?? "00:00", });

    return instant && { instant, hasTime: Boolean(time), absolute: false, };
  }
  const instant = toValidDate(text, { timeZone, });

  return instant && { instant, hasTime: text.length > DATE_ONLY_LENGTH, absolute: TIME_WITH_ZONE.test(text), };
}

/** The Jalali day and time of the date; null for no date and outside the years that the Jalali calendar covers. */
export function jalaliParts (date: Date | string | null | undefined, timeZone: string): ReturnType<typeof toJalali> | null {
  return !date || formatJalaliPattern(date, "yyyy", { timeZone, }) === null ? null : toJalali(date, { timeZone, });
}

function storesOnlyDays (appearance: JalaliPickerAppearance): boolean {
  return appearance === "dayOnly" || appearance === "monthOnly";
}

/**
 * The value that a field stores: ISO text for date text, any other date as it is, null when the value is no date.
 * Text without an offset belongs to the time zone of the field, never to that of the server.
 */
export function toStorableDate (value: unknown, appearance: JalaliPickerAppearance, timeZone: string): unknown {
  if (typeof value !== "string") return toValidDate(value as JalaliDateValue) ? value : null;
  const read = readDateText(value, timeZone);

  if (!read) return null;
  const { absolute, instant, } = read;

  // `new Date`, which the database adapters use, cannot read every form that is accepted here.
  if (absolute) return Date.parse(value) === instant.getTime() ? value : instant.toISOString();
  const day = storesOnlyDays(appearance) ? jalaliParts(instant, timeZone) : null;

  return day ? toStoredJalaliInstant(day, appearance, timeZone) : instant.toISOString();
}

/** The first or the last millisecond of a Jalali day, or of its Jalali month for `monthOnly`. */
export function dayEdge (
  picked: JalaliDay, edge: "start" | "end", appearance: JalaliPickerAppearance, timeZone: string
): Date {
  const { year, month, } = picked;
  const day = appearance !== "monthOnly" ? picked.day : edge === "start" ? 1 : jalaliMonthLength(year, month);
  const gregorian = jalaliToGregorian(year, month, day);
  // A day of 23 or 25 hours ends where the next one starts.
  const date = new Date(Date.UTC(gregorian.year, gregorian.month - 1, gregorian.day + (edge === "end" ? 1 : 0)));
  const midnight = toValidDate(date.toISOString().slice(0, DATE_ONLY_LENGTH), { timeZone, });

  if (!midnight) throw new RangeError("Invalid time zone.");

  return edge === "end" ? new Date(midnight.getTime() - 1) : midnight;
}

/** The instant of a `min` ("start") or `max` ("end"); null when it is no date text. A configuration in JavaScript can hold any value. */
export function resolveBound (
  text: unknown, edge: "start" | "end", appearance: JalaliPickerAppearance, timeZone: string
): Date | null {
  if (typeof text !== "string") return null;
  const read = readDateText(text, timeZone);

  if (!read) return null;
  const { absolute, hasTime, instant, } = read;

  // An ISO date-time in such a year is a Jalali date with the wrong separator. As a limit it would refuse every date, or none.
  if (hasTime && !absolute && ISO_IN_JALALI_YEAR.test(plainDateText(text))) return null;
  // A field that stores only days has no use for the time of a bound.
  if (absolute || (hasTime && !storesOnlyDays(appearance))) return instant;
  const day = jalaliParts(instant, timeZone);

  return day ? dayEdge(day, edge, appearance, timeZone) : instant;
}
