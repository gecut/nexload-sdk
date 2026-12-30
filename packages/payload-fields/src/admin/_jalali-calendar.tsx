import type { Matcher, OnSelectHandler } from "react-day-picker";

import { DayPicker, enUS, faIR } from "@daypicker/persian";
import { useTranslation } from "@payloadcms/ui";
import { useState } from "react";

import { gregorianToJalali, jalaliMonthLength, jalaliToGregorian, toJalali } from "@nexload-sdk/persian/date";

import type { JalaliPickerAppearance } from "../date/picker-types.js";

import { jalaliParts } from "../date/date-text.js";
import { resolveLanguage } from "../i18n/messages.js";

type JalaliDay = { year: number, month: number, day: number };

type RangeInput = { today: Date, value: Date | null, min?: Date, max?: Date, yearsAhead: number, timeZone: string };

type Props = {
  appearance: JalaliPickerAppearance
  timeZone: string
  value: Date | null
  min?: Date
  max?: Date
  /** Jalali years after the current one that the calendar offers. */
  yearsAhead: number
  digits: "persian" | "latin"
  /** Shows the calendar without a choice. */
  disabled?: boolean
  /** `clicks` counts the clicks at one place; it is zero for a key and for assistive technology. */
  onPick: (picked: JalaliDay, clicks: number) => void
};

const YEARS_BEFORE = 100;

const monthNumber = ({ year, month, }: JalaliDay): number => year * 12 + month - 1;
const firstDay = (month: number): JalaliDay => ({ year: Math.floor(month / 12), month: month % 12 + 1, day: 1, });

/** DayPicker uses browser-local dates to represent calendar days. */
function toCalendarDate ({ year, month, day, }: JalaliDay): Date {
  const gregorian = jalaliToGregorian(year, month, day);

  return new Date(gregorian.year, gregorian.month - 1, gregorian.day, 12);
}

/**
 * The first and the last month of the calendar, and the date that it shows at first.
 * `min`, `max` and the offered years limit the months, but a stored date always stays reachable.
 */
export function calendarRange ({ today, value, min, max, yearsAhead, timeZone, }: RangeInput): { startMonth: Date, endMonth: Date, shown: Date } {
  const monthOf = (date: Date | null | undefined) => {
    const parts = jalaliParts(date, timeZone);

    return parts ? monthNumber(parts) : undefined;
  };
  const now = toJalali(today, { timeZone, });
  const stored = jalaliParts(value, timeZone);
  const first = monthOf(min);
  const last = monthOf(max);
  const yearOf = (month: number | undefined) => firstDay(month ?? monthNumber(now)).year;
  const lastOffered = Math.max(now.year + yearsAhead, yearOf(first)) * 12 + 11;
  let start = first ?? Math.max(1, Math.min(now.year, yearOf(last)) - YEARS_BEFORE) * 12;
  let end = Math.min(last ?? lastOffered, lastOffered);
  const shown = Math.max(start, Math.min(end, monthNumber(now)));

  if (stored) {
    start = Math.min(start, monthNumber(stored));
    end = Math.max(end, monthNumber(stored));
  }

  return {
    startMonth: toCalendarDate(firstDay(start)),
    endMonth: toCalendarDate(firstDay(end)),
    shown: toCalendarDate(stored ?? (shown === monthNumber(now) ? now : firstDay(shown))),
  };
}

/** The days outside `min` and `max`. For `monthOnly` each day stands for its whole month. */
function outsideBounds ({ appearance, timeZone, min, max, }: Pick<Props, "appearance" | "timeZone" | "min" | "max">): Matcher[] | undefined {
  const first = jalaliParts(min, timeZone);
  const last = jalaliParts(max, timeZone);
  const months = appearance === "monthOnly";
  const matchers: Matcher[] = [];

  if (first) matchers.push({ before: toCalendarDate(months ? { ...first, day: 1, } : first), });
  if (last) matchers.push({ after: toCalendarDate(months ? { ...last, day: jalaliMonthLength(last.year, last.month), } : last), });

  return matchers.length ? matchers : undefined;
}

/** The month calendar of a Jalali date. The entry that uses it imports `./jalali-calendar.css`. */
export function JalaliCalendar ({ appearance, timeZone, value, min, max, yearsAhead, digits, disabled, onPick, }: Props) {
  const lang = resolveLanguage(useTranslation().i18n.language);
  const [today] = useState(() => new Date());
  // The month that the arrows or the dropdowns chose, for as long as the date stays the same.
  const [browsed, setBrowsed] = useState<{ month: Date, time: number | undefined } | null>(null);
  const time = value?.getTime();
  const { startMonth, endMonth, shown, } = calendarRange({ today, value, min, max, yearsAhead, timeZone, });
  const selected = jalaliParts(value, timeZone);

  if (browsed && !Object.is(browsed.time, time)) setBrowsed(null);

  const pick: OnSelectHandler<Date> = (date, _day, _modifiers, { detail, }) =>
    onPick(gregorianToJalali(date.getFullYear(), date.getMonth() + 1, date.getDate()), detail);

  return (
    <DayPicker
      captionLayout="dropdown"
      dir={lang === "fa" ? "rtl" : "ltr"}
      disabled={disabled || outsideBounds({ appearance, timeZone, min, max, })}
      endMonth={endMonth}
      // In a popover above its input a longer month would move the arrows away from under the pointer.
      fixedWeeks
      locale={lang === "fa" ? faIR : enUS}
      mode="single"
      month={browsed?.month ?? shown}
      numerals={digits === "latin" ? "latn" : "arabext"}
      onMonthChange={(month) => setBrowsed({ month, time, })}
      onSelect={disabled ? undefined : pick}
      required
      selected={selected ? toCalendarDate(selected) : undefined}
      showOutsideDays
      startMonth={startMonth}
    />
  );
}
