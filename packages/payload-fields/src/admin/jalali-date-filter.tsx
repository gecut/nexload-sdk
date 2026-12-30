"use client";

import { useTranslation } from "@payloadcms/ui";
import { useId, useRef } from "react";

import { formatJalaliPattern, toValidDate } from "@nexload-sdk/persian/date";
import { stripInvisible } from "@nexload-sdk/persian/text";

import type { JalaliDateDisplayOptions } from "../date/format-date.js";
import type { JalaliPickerAppearance } from "../date/picker-types.js";

import { resolveBound, startsWithJalaliYear, toStorableDate } from "../date/date-text.js";
import { toStoredJalaliInstant } from "../date/stored-instant.js";
import { resolveLanguage, t } from "../i18n/messages.js";
import { ExistsSelect } from "./_exists-select.js";
import { DATE_FORMAT, DATE_FORMATS, exampleText, JalaliDateInput } from "./_jalali-date-input.js";
import { isList, useListCondition } from "./_use-list-condition.js";
import "./jalali-calendar.css";

type DateOptions = { appearance: JalaliPickerAppearance, timeZone: string };

type Props = DateOptions & {
  /** The name of the field in the query. */
  name: string
  display: JalaliDateDisplayOptions
  calendarYearsAhead?: number
};

const LIST_SEPARATOR = /[,،]/;
/** A time at the end of the text. */
const TIME = /\s+([\d۰-۹٠-٩]{1,2}:[\d۰-۹٠-٩]{2})\s*$/;

/**
 * The date input of Payload stores a day as noon in UTC, less the part of an hour in the offset of the browser:
 * no part, a half (Tehran) or three quarters (Kathmandu).
 */
const PAYLOAD_NOONS = ["12:00", "11:30", "11:15"];

/**
 * With dashes and a time the text of a client is a Gregorian date-time. A person writes such a year only as a Jalali one,
 * and the input of the field reads it so.
 */
function readDate (entered: string, operator: string, { appearance, timeZone, }: DateOptions): Date | null {
  const text = startsWithJalaliYear(entered) ? entered.replaceAll("-", "/") : entered;
  const start = resolveBound(text, "start", appearance, timeZone);
  const end = resolveBound(text, "end", appearance, timeZone);

  if (operator === "greater_than_equal" || operator === "less_than") return start;
  if (operator === "greater_than" || operator === "less_than_equal") return end;
  // Only a text with a time has one instant in place of two edges.
  if (appearance === "dayAndTime") return start?.getTime() === end?.getTime() ? start : null;

  return toValidDate(toStorableDate(text, appearance, timeZone) as string | null);
}

/** The values that the query needs for one date of the text. */
function readValues (text: string, operator: string, options: DateOptions): string[] | null {
  const instant = readDate(text, operator, options)?.toISOString();

  if (!instant) return null;
  if (options.appearance !== "dayOnly" || (operator !== "equals" && operator !== "not_equals" && !isList(operator))) return [instant];
  const startOf = (date: string) => readDate(date, "greater_than_equal", options)?.getTime();
  const [day = ""] = instant.split("T");

  // Noon in a time zone far to the east lies in the day before in UTC. That day is not the one of the text.
  if (startOf(day) !== startOf(text)) return [instant];

  return isList(operator) ? [instant, ...PAYLOAD_NOONS.map((time) => `${day}T${time}:00.000Z`)] : [day];
}

/**
 * The value of a filter for the text of a person, or `null` when the text cannot be read. A day stands for its first or its
 * last millisecond, as the operator needs. For an equal value it is the day itself, which Payload compares as a whole. A list
 * cannot hold a day, so it holds the instants that this package and the date input of Payload store for it.
 */
export function toFilterValue (text: string, operator: string, options: DateOptions): string | null {
  if (operator === "exists") return text === "true" || text === "false" ? text : null;
  const values = (isList(operator) ? text.split(LIST_SEPARATOR) : [text]).map((part) => readValues(part, operator, options));

  return values.every((dates) => dates !== null) ? Array.from(new Set(values.flat())).join() : null;
}

/** The text for a value of the query. An unreadable value from a link stays as it is. */
function toFilterText (value: string, operator: string, options: DateOptions, digits: "persian" | "latin"): string {
  const { appearance, timeZone, } = options;
  const format = (date: string) => {
    const text = (pattern: string) => formatJalaliPattern(date, pattern, { timeZone, digits, });
    const day = text(DATE_FORMAT);

    // The edge of a day comes from a text without a time.
    return day && readDate(day, operator, options)?.getTime() === toValidDate(date, { timeZone, })?.getTime()
      ? day
      : text(DATE_FORMATS[appearance]) ?? date;
  };

  // A day of a list has more than one value.
  return Array.from(new Set((isList(operator) ? value.split(",") : [value]).map(format))).join(digits === "latin" ? ", " : "، ");
}

/** The filter of a Jalali date in the list view of Payload. */
export function JalaliDateFilter ({ name, appearance, display, timeZone, calendarYearsAhead = 0, }: Props) {
  const { i18n, t: translate, } = useTranslation();
  const language = i18n.language;
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const options = { appearance, timeZone, };
  const digits = display.digits ?? "persian";
  const { attach, operator, text, invalid, alerting, enter, settle, } = useListCondition(name, {
    read: (entered, condition) => toFilterValue(entered, condition, options),
    show: (value, condition) => toFilterText(value, condition, options, digits),
    accepts: (value, condition) => (isList(condition) ? value.split(",") : [value]).every((date) => toValidDate(date, { timeZone, })),
  });
  const parts = isList(operator) ? text.split(LIST_SEPARATOR) : [text];
  const readableDays = parts.filter((part) => readDate(part, "greater_than_equal", options));

  const chooseDay = (picked: { year: number, month: number, day: number }) => {
    const day = formatJalaliPattern(toStoredJalaliInstant(picked, appearance, timeZone), DATE_FORMAT, { timeZone, digits, }) ?? "";

    if (isList(operator)) {
      const startOf = (part: string) => readDate(part, "greater_than_equal", options)?.getTime();
      const listed = readableDays.some((part) => startOf(part) === startOf(day));

      enter([...readableDays.map((part) => part.trim()), ...(listed ? [] : [day])].join(digits === "latin" ? ", " : "، "));

      return;
    }
    const time = appearance === "dayAndTime" ? TIME.exec(stripInvisible(text))?.[1] : undefined;

    enter([day, time].filter(Boolean).join(" "));
  };

  const needsTime = readableDays.length === parts.length;

  return (
    <div className="jalali-date-filter" ref={attach}>
      {operator === "exists"
        ? <ExistsSelect onEnter={enter} text={text} />
        : (
          <JalaliDateInput
            appearance={appearance}
            calendar={{ value: readDate(readableDays.at(-1) ?? "", "greater_than_equal", options), yearsAhead: calendarYearsAhead, }}
            className="jalali-date-field__input condition-value-text"
            describedBy={alerting ? `${id}-invalid` : undefined}
            digits={digits}
            disabled={!operator}
            id={id}
            inputRef={inputRef}
            invalid={invalid}
            label={translate("general:enterAValue")}
            onEnter={enter}
            onLeave={() => {
              // The value of a moment does not tell whether the person wrote the time of an edge.
              if (appearance !== "dayAndTime") settle();
            }}
            onPick={chooseDay}
            placeholder={exampleText(appearance, resolveLanguage(language) === "en" ? "latin" : digits)}
            text={text}
            timeZone={timeZone}
          />
        )}
      {alerting && <p className="jalali-date-filter__error" id={`${id}-invalid`} role="alert">{t(language, needsTime ? "date.time" : "date.invalid")}</p>}
    </div>
  );
}
