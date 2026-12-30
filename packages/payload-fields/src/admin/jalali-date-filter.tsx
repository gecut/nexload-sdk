"use client";

import type { Where } from "payload";

import { useListQuery, useTranslation } from "@payloadcms/ui";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { formatJalaliPattern, toValidDate } from "@nexload-sdk/persian/date";

import type { JalaliDateDisplayOptions } from "../date/format-date.js";
import type { JalaliPickerAppearance } from "../date/picker-types.js";

import { resolveBound, startsWithJalaliYear, toStorableDate } from "../date/date-text.js";
import { toStoredJalaliInstant } from "../date/stored-instant.js";
import { resolveLanguage, t } from "../i18n/messages.js";
import { DATE_FORMAT, DATE_FORMATS, exampleText, JalaliDateInput } from "./_jalali-date-input.js";
import { useMistake } from "./_use-mistake.js";
import "./jalali-calendar.css";

type DateOptions = { appearance: JalaliPickerAppearance, timeZone: string };

type Props = DateOptions & {
  /** The name of the field in the query. */
  name: string
  display: JalaliDateDisplayOptions
  calendarYearsAhead?: number
};

/** The condition of the filter as the query holds it. */
type Condition = { name: string, operator: string, value: string | undefined, count: number };

type Shown = Condition & {
  text: string
  /** The value that this filter gave to the query and that has not come back yet. */
  sent: { value: string | undefined } | null
  /** The value at the first render. Payload's own state of this place keeps it, also when another condition moves here. */
  first: string | undefined
  /** Counts the times that the text must be written again. */
  rewrites: number
};

type Group = { and: Array<Record<string, Record<string, unknown> | undefined>> };

const LIST_SEPARATOR = /[,،]/;
/** A time at the end of the text. */
const TIME = /\s+([\d۰-۹٠-٩]{1,2}:[\d۰-۹٠-٩]{2})\s*$/;

/**
 * The date input of Payload stores a day as noon in UTC, less the part of an hour in the offset of the browser:
 * no part, a half (Tehran) or three quarters (Kathmandu).
 */
const PAYLOAD_NOONS = ["12:00", "11:30", "11:15"];

const isList = (operator: string | undefined) => operator === "in" || operator === "not_in";

/**
 * With dashes and a time the text of a client is a Gregorian date-time. A person writes such a year only as a Jalali one,
 * and the input of the field reads it so.
 */
function readDate (entered: string, operator: string, { appearance, timeZone, }: DateOptions): Date | null {
  const text = startsWithJalaliYear(entered.trim()) ? entered.replaceAll("-", "/") : entered;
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
function toFilterText (value: string | undefined, operator: string, options: DateOptions, digits: "persian" | "latin"): string {
  if (!value || operator === "exists") return value ?? "";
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

/**
 * The conditions in the order in which Payload shows them. A link can hold a shorter form of the query.
 * Payload has the same function, but its package must stay out of the browser.
 */
function conditionGroups (where: Where | undefined): Group[] {
  const { and, or, } = where ?? {};

  if (Array.isArray(or)) return (and ? or : or.map((group) => (group.and ? group : { and: [group], }))) as Group[];

  return where ? [{ and: Array.isArray(and) ? and : [where], }] as Group[] : [];
}

/** Payload renders a filter without its place in the query, but the lists on the page have the order of the query. */
function placeInQuery (box: Element): { or: number, and: number } | null {
  const position = (list: string) => {
    const item = box.closest(`.where-builder__${list}-filters > li`);

    return item?.parentElement ? Array.from(item.parentElement.children).indexOf(item) : -1;
  };
  const place = { or: position("or"), and: position("and"), };

  return place.or < 0 || place.and < 0 ? null : place;
}

function valueText (value: unknown): string | undefined {
  return value === undefined || value === null || value === "" ? undefined : String(value);
}

function holdsDates (value: string, operator: string, timeZone: string): boolean {
  if (operator === "exists") return value === "true" || value === "false";

  return (isList(operator) ? value.split(",") : [value]).every((date) => toValidDate(date, { timeZone, }));
}

/**
 * Follows the query. After a change of the operator, and once more a moment later, Payload writes the value that its own
 * state holds: none, the first one, or one of another field that stood here. It does not know what this filter wrote, so the
 * text of the person stays.
 */
function follow (shown: Shown | null, now: Condition, options: DateOptions, digits: "persian" | "latin"): Shown {
  // Payload adds a group at the end, so a condition that did not change stays the same one.
  if (shown && shown.name === now.name && shown.operator === now.operator && shown.value === now.value && shown.count <= now.count) {
    return shown.count === now.count ? shown : { ...shown, count: now.count, };
  }
  // Any other change of the count can bring another condition to this place.
  if (shown && shown.name === now.name && shown.count === now.count) {
    const sameOperator = shown.operator === now.operator;

    if (sameOperator && shown.sent && shown.sent.value === now.value) return { ...shown, value: now.value, sent: null, };
    if (now.value === undefined || (!sameOperator && (now.value === shown.first || !holdsDates(now.value, now.operator, options.timeZone)))) {
      const text = sameOperator || (shown.operator !== "exists" && now.operator !== "exists") ? shown.text : "";

      return { ...shown, ...now, text, sent: { value: toFilterValue(text, now.operator, options) ?? undefined, }, rewrites: shown.rewrites + 1, };
    }
  }

  return {
    ...now,
    text: toFilterText(now.value, now.operator, options, digits),
    sent: null,
    first: shown ? shown.first : now.value,
    rewrites: shown?.rewrites ?? 0,
  };
}

/** The filter of a Jalali date in the list view of Payload. */
export function JalaliDateFilter ({ name, appearance, display, timeZone, calendarYearsAhead = 0, }: Props) {
  const { query, handleWhereChange, } = useListQuery();
  const { i18n, t: translate, } = useTranslation();
  const language = i18n.language;
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [place, setPlace] = useState<ReturnType<typeof placeInQuery>>(null);
  const [stored, setShown] = useState<Shown | null>(null);
  const [mistake, setMistake] = useMistake(box);
  const written = useRef(0);
  const options = { appearance, timeZone, };
  const digits = display.digits ?? "persian";
  const groups = conditionGroups(query?.where);
  const condition = place ? groups.at(place.or)?.and.at(place.and)?.[name] : undefined;
  const operator = condition && Object.keys(condition)[0];
  let shown = stored;

  if (condition && operator) {
    shown = follow(stored, { name, operator, value: valueText(condition[operator]), count: groups.length, }, options, digits);
    if (shown !== stored) setShown(shown);
  }

  const text = shown?.text ?? "";
  const invalid = Boolean(operator && text.trim() && toFilterValue(text, operator, options) === null);
  const parts = isList(operator) ? text.split(LIST_SEPARATOR) : [text];
  const readableDays = parts.filter((part) => readDate(part, "greater_than_equal", options));

  const write = (value: string | undefined) => {
    if (!place || !operator) return;
    const or = groups.map((group, orIndex) => orIndex !== place.or ? group : {
      ...group, and: group.and.map((other, andIndex) => andIndex === place.and ? { [name]: { [operator]: value, }, } : other),
    });

    void handleWhereChange?.({ or, } as Where);
  };

  useEffect(() => {
    if (!shown || written.current === shown.rewrites) return;
    written.current = shown.rewrites;
    if (shown.sent && shown.sent.value !== shown.value) write(shown.sent.value);
  });

  const enter = (entered: string) => {
    if (!shown || !operator) return;
    const value = entered.trim() ? toFilterValue(entered, operator, options) : undefined;

    setMistake(value === null ? "unnamed" : "none");
    if (value === null || value === (shown.sent ?? shown).value) {
      setShown({ ...shown, text: entered, });

      return;
    }
    setShown({ ...shown, text: entered, sent: { value, }, });
    write(value);
  };

  const leave = () => {
    // The value of a moment does not tell whether the person wrote the time of an edge.
    if (!shown || appearance === "dayAndTime") return;
    const value = toFilterValue(shown.text, shown.operator, options);

    if (value) setShown({ ...shown, text: toFilterText(value, shown.operator, options, digits), });
  };

  const chooseDay = (picked: { year: number, month: number, day: number }) => {
    const day = formatJalaliPattern(toStoredJalaliInstant(picked, appearance, timeZone), DATE_FORMAT, { timeZone, digits, }) ?? "";

    if (isList(operator)) {
      const startOf = (part: string) => readDate(part, "greater_than_equal", options)?.getTime();
      const listed = readableDays.some((part) => startOf(part) === startOf(day));

      enter([...readableDays.map((part) => part.trim()), ...(listed ? [] : [day])].join(digits === "latin" ? ", " : "، "));

      return;
    }
    const time = appearance === "dayAndTime" ? TIME.exec(text)?.[1] : undefined;

    enter([day, time].filter(Boolean).join(" "));
  };

  // The place is known when the element is on the page, and it stays: Payload mounts a moved condition again.
  const attach = useCallback((element: HTMLDivElement | null) => {
    box.current = element;
    if (element) setPlace(placeInQuery(element));
  }, []);

  // While the person types, the text may still become a date.
  const alerting = invalid && mistake !== "unnamed";
  const needsTime = readableDays.length === parts.length;

  return (
    <div className="jalali-date-filter" ref={attach}>
      {operator === "exists"
        ? (
          <select
            aria-label={translate("general:enterAValue")}
            className="condition-value-text"
            onChange={({ target, }) => enter(target.value)}
            value={text}
          >
            <option value="">{""}</option>
            <option value="true">{translate("general:true")}</option>
            <option value="false">{translate("general:false")}</option>
          </select>
        )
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
            onLeave={leave}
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
