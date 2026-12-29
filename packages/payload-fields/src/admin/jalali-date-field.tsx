"use client";

import type { DateFieldClientProps } from "payload";
import type { OnSelectHandler } from "react-day-picker";

import {
  FieldDescription,
  FieldError,
  FieldLabel,
  useField,
  useTranslation,
} from "@payloadcms/ui";
import { type MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import "react-day-picker/style.css";
import { DayPicker, enUS, faIR } from "react-day-picker/persian";

import {
  formatJalaliPattern,
  gregorianToJalali,
  jalaliToGregorian,
  parseJalaliDate,
  TEHRAN_TIME_ZONE,
  toJalali,
} from "@nexload-sdk/persian/date";

import type { JalaliPickerAppearance } from "../date/picker-types.js";

import { formatJalaliDate, type JalaliDateDisplayOptions } from "../date/format-date.js";
import { toStoredJalaliInstant } from "../date/stored-instant.js";
import { resolveLanguage, t } from "../i18n/messages.js";
import { fieldLabel } from "../internal/field-label.js";
import { UNREADABLE_ENTRY } from "../internal/unreadable-entry.js";

type Props = {
  appearance: JalaliPickerAppearance
  display: JalaliDateDisplayOptions
  timeZone?: string
  calendarYearsAhead?: number
};

type Draft = { text: string, value: string };

// The month that the arrows or the dropdowns chose, for as long as the date stays the same.
type BrowsedMonth = { month: Date, date: string | null | undefined };

type CalendarSide = "above" | "below";

type JalaliDay = { year: number, month: number, day: number };

// DayPicker uses browser-local dates to represent calendar days.
function toCalendarDate ({ year, month, day, }: JalaliDay): Date {
  const gregorian = jalaliToGregorian(year, month, day);

  return new Date(gregorian.year, gregorian.month - 1, gregorian.day, 12);
}

/** Esfand of the last offered year, or the month of a later stored date. */
function lastCalendarMonth (stored: JalaliDay | undefined, yearsAhead: number, timeZone: string): Date {
  const lastYear = toJalali(new Date(), { timeZone, }).year + yearsAhead;

  return toCalendarDate(stored && stored.year > lastYear
    ? { year: stored.year, month: stored.month, day: 1, }
    : { year: lastYear, month: 12, day: 1, });
}

/** The upper edge of the visible area. A scroll box around the field, like the sidebar of a document, begins below the window's. */
function visibleTop (input: HTMLElement): number {
  let limit = 0;

  for (let box = input.parentElement; box; box = box.parentElement) {
    if (getComputedStyle(box).overflowY !== "visible") limit = Math.max(limit, box.getBoundingClientRect().top);
  }

  return limit;
}

/**
 * Above the input only when the calendar fits there and not below. When it fits nowhere it stays below: the page can scroll
 * to what is below the window, but not to what is above its own beginning. The same is true of a scroll box.
 * Expects the calendar below the input, so the space that a consumer puts between counts.
 */
function calendarSide (input: HTMLElement, calendar: HTMLElement): CalendarSide {
  // In the flow of the page the calendar always follows the input.
  if (getComputedStyle(calendar).position === "static") return "below";
  const { top, bottom, } = input.getBoundingClientRect();
  const end = calendar.getBoundingClientRect().bottom;

  return end > window.innerHeight && end - bottom <= top - visibleTop(input) ? "above" : "below";
}

function parseInput (
  text: string, appearance: JalaliPickerAppearance, timeZone: string, currentDay: string | null
): string | null {
  const [dayText, timeText, extra] = text.trim().split(/\s+/);
  const day = appearance === "timeOnly" ? currentDay : dayText;
  const time = appearance === "timeOnly" ? dayText : timeText;

  if (extra || !day || (appearance === "timeOnly" && timeText)) return null;
  const hasTime = appearance === "dayAndTime" || appearance === "timeOnly";

  if (hasTime !== Boolean(time)) return null;

  // Month-only input needs calendar parts before applying the target timezone.
  const parsed = parseJalaliDate(day, { timeZone: appearance === "monthOnly" ? "UTC" : timeZone, time, });

  if (!parsed) return null;

  return appearance === "monthOnly"
    ? toStoredJalaliInstant(toJalali(parsed, { timeZone: "UTC", }), appearance, timeZone)
    : parsed.toISOString();
}

/**
 * A chosen day closes the calendar, so the second click of a double click on it would press what lies underneath.
 * `detail` counts the clicks; a new one starts at one. Call the result at a choice: do further clicks belong to it?
 */
function useSwallowedClicks () {
  const [clicksGoOn, setClicksGoOn] = useState(false);

  useEffect(() => {
    if (!clicksGoOn) return;

    const swallow = (event: globalThis.MouseEvent) => {
      if (event.detail === 1) setClicksGoOn(false);
      if (event.detail <= 1) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    window.addEventListener("mousedown", swallow, { capture: true, });
    window.addEventListener("click", swallow, { capture: true, });

    return () => {
      window.removeEventListener("mousedown", swallow, { capture: true, });
      window.removeEventListener("click", swallow, { capture: true, });
    };
  }, [clicksGoOn]);

  return setClicksGoOn;
}

export const JalaliDateFieldComponent = ({
  field, path: providedPath, appearance, display, timeZone = display.timeZone ?? TEHRAN_TIME_ZONE,
  calendarYearsAhead = 0, readOnly: readOnlyProp,
}: DateFieldClientProps & Props) => {
  // Payload passes only the lock from the permissions as a prop.
  const readOnly = readOnlyProp || field.admin?.readOnly;
  const { i18n, } = useTranslation();
  const lang = resolveLanguage(i18n.language);
  const invalidMessage = t(lang, "date.invalid");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<CalendarSide>("below");
  const swallowFurtherClicks = useSwallowedClicks();
  const [browsed, setBrowsed] = useState<BrowsedMonth | null>(null);
  const control = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const openingClicksGoOn = useRef(false);
  const lastActionWasTouch = useRef(false);
  const validate = useCallback(
    (currentValue: string | null | undefined) => currentValue === UNREADABLE_ENTRY ? invalidMessage : true,
    [invalidMessage]
  );
  const { value, initialValue, setValue, path, showError, errorMessage, disabled, } = useField<string | null>({
    potentiallyStalePath: providedPath,
    validate,
  });
  const unreadable = value === UNREADABLE_ENTRY;
  // Payload unmounts the field of a hidden tab, so after a remount only the initial value is left to read.
  const lastReadable = useRef(unreadable ? initialValue : value);

  useEffect(() => {
    if (value !== UNREADABLE_ENTRY) lastReadable.current = value;
  }, [value]);

  // A read-only field has no calendar, and an open one must not come back unmeasured when the field can be edited again.
  if (open && readOnly) setOpen(false);

  const closeCalendar = (nextFocus: HTMLElement | null = inputRef.current) => {
    setOpen(false);
    nextFocus?.focus();
  };

  useEffect(() => {
    if (!open) return;

    const closeOutside = (event: Event) => {
      if (!control.current?.contains(event.target as Node)) setOpen(false);
    };

    // The focus trap of a drawer hears Escape on the document, before React, and then lets the focus out of the drawer.
    // Only a capture listener on the window comes earlier.
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !control.current?.contains(event.target as Node)) return;
      event.stopImmediatePropagation();
      closeCalendar();
    };

    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    window.addEventListener("keydown", closeOnEscape, { capture: true, });

    return () => {
      window.removeEventListener("keydown", closeOnEscape, { capture: true, });
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  // An unreadable text must not cost the day or the time that the field already had.
  const readable = unreadable ? lastReadable.current : value;
  const locked = readOnly || disabled;
  const dateFormat = "yyyy/MM/dd";
  const timeFormat = "HH:mm";
  const pattern = appearance === "timeOnly" ? timeFormat : appearance === "dayAndTime" ? `${dateFormat} ${timeFormat}` : dateFormat;
  const dateText = formatJalaliPattern(readable, dateFormat, { timeZone, });
  const parts = readable && dateText ? toJalali(readable, { timeZone, }) : undefined;
  const selected = parts ? toCalendarDate(parts) : undefined;
  const month = browsed && browsed.date === readable ? browsed.month : selected ?? new Date();
  const activeDraft = draft?.value === value ? draft : null;
  const valueText = readOnly
    ? formatJalaliDate(value, display)
    : activeDraft?.text ?? formatJalaliPattern(value, pattern, { timeZone, digits: display.digits, });
  const text = valueText ?? (unreadable ? t(lang, "ui.unreadable") : "");
  const inputId = `field-${path.replace(/\./g, "__")}`;
  const label = fieldLabel(field.label, i18n.language);
  const errorId = `${inputId}-invalid`;
  const calendarId = `${inputId}-calendar`;
  const hasCalendar = appearance !== "timeOnly";

  const openCalendar = () => {
    if (open || !hasCalendar || locked) return;
    openingClicksGoOn.current = true;
    lastActionWasTouch.current = false;
    setBrowsed(null);
    setSide("below");
    setOpen(true);
  };

  // React calls this once, when the calendar appears and before the browser paints it. The page itself must never scroll
  // to the calendar: that would put something else under the pointer between two clicks.
  const placeCalendar = useCallback((calendar: HTMLDivElement | null) => {
    if (calendar && inputRef.current) setSide(calendarSide(inputRef.current, calendar));
  }, []);

  // The calendar touches the input, so a hand that moves a little during a double click can cross the edge between them.
  // Above the input the second click would then choose a day of the last row. `detail` counts the clicks; a new one starts at one.
  const isOpeningClick = ({ detail, }: MouseEvent) => {
    if (detail <= 1) openingClicksGoOn.current = false;

    return openingClicksGoOn.current;
  };

  const clear = () => {
    setDraft(null);
    setValue(null);
  };

  const chooseDay: OnSelectHandler<Date> = (date, _day, _modifiers, { detail, }) => {
    setDraft(null);
    const picked = gregorianToJalali(date.getFullYear(), date.getMonth() + 1, date.getDate());
    setValue(toStoredJalaliInstant({ ...picked, hour: parts?.hour, minute: parts?.minute, }, appearance, timeZone));
    // Only the clicks of a mouse go on. A key and assistive technology have the count zero.
    swallowFurtherClicks(detail > 0 && !lastActionWasTouch.current);
    // In the input, the focus would open the keyboard of a phone again.
    closeCalendar(lastActionWasTouch.current ? control.current : inputRef.current);
  };

  return (
    <div className={`field-type jalali-date-field${showError || unreadable ? " error" : ""}`}>
      <FieldLabel htmlFor={inputId} label={field.label} localized={field.localized} path={path} required={field.required} />
      {/* FieldError also reads the error of its path from the form state, so an unreadable entry takes the path away. */}
      <FieldError message={errorMessage} path={unreadable ? "" : path} showError={showError && !unreadable} />
      {readOnly
        ? <span className="jalali-date-field__text" id={inputId}>{text || "—"}</span>
        : (
          <div
            className="jalali-date-field__control"
            ref={control}
            style={{ position: "relative", outline: "none", }}
            // Takes the focus after a day was chosen with a finger.
            tabIndex={-1}
          >
            <input
              aria-controls={open ? calendarId : undefined}
              aria-describedby={unreadable ? errorId : undefined}
              aria-expanded={hasCalendar ? open : undefined}
              aria-haspopup={hasCalendar ? "dialog" : undefined}
              aria-invalid={Boolean(unreadable || showError)}
              className="jalali-date-field__input"
              dir="ltr"
              id={inputId}
              onBlur={() => {
                if (!unreadable) setDraft(null);
              }}
              onChange={(event) => {
                const input = event.target.value;

                if (!input.trim()) {
                  clear();

                  return;
                }

                const currentDay = appearance === "timeOnly" ? dateText ?? formatJalaliPattern(new Date(), dateFormat, { timeZone, }) : null;
                const next = parseInput(input, appearance, timeZone, currentDay) ?? UNREADABLE_ENTRY;

                if (next !== UNREADABLE_ENTRY) setBrowsed(null);

                setDraft({ text: input, value: next, });
                setValue(next);
              }}
              onClick={openCalendar}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") openCalendar();
              }}
              placeholder={pattern}
              readOnly={locked}
              ref={inputRef}
              role={hasCalendar ? "combobox" : undefined}
              type="text"
              value={text}
            />
            {open && (
              <div
                aria-label={t(lang, "ui.calendar")}
                className="jalali-date-field__calendar"
                data-side={side}
                id={calendarId}
                onClickCapture={(event) => {
                  if (isOpeningClick(event)) event.stopPropagation();
                }}
                onKeyDown={() => { lastActionWasTouch.current = false; }}
                onMouseDown={(event) => {
                  if (isOpeningClick(event)) event.preventDefault();
                }}
                onPointerDown={(event) => { lastActionWasTouch.current = event.pointerType === "touch"; }}
                ref={placeCalendar}
                role="dialog"
                style={{
                  position: "var(--jalali-date-calendar-position, absolute)" as "absolute",
                  [side === "above" ? "insetBlockEnd" : "insetBlockStart"]: "100%",
                  insetInlineStart: 0,
                  zIndex: "var(--z-popup)",
                  background: "var(--theme-elevation-0)",
                  outline: "none",
                }}
                // A click between the buttons must keep the focus in here, or Escape goes to the drawer instead.
                tabIndex={-1}
              >
                <DayPicker
                  captionLayout="dropdown"
                  dir={lang === "fa" ? "rtl" : "ltr"}
                  disabled={locked}
                  endMonth={lastCalendarMonth(parts, calendarYearsAhead, timeZone)}
                  // Above the input a longer month would move the arrows away from under the pointer.
                  fixedWeeks
                  locale={lang === "fa" ? faIR : enUS}
                  mode="single"
                  month={month}
                  numerals={display.digits === "latin" ? "latn" : "arabext"}
                  onMonthChange={(next) => setBrowsed({ month: next, date: readable, })}
                  onSelect={locked ? undefined : chooseDay}
                  required
                  selected={selected}
                  showOutsideDays
                />
              </div>
            )}
          </div>
        )}
      {unreadable && <p id={errorId} role="alert">{invalidMessage}</p>}
      <FieldDescription description={field.admin?.description} path={path} />
      {!locked && value && (
        <button
          aria-label={label && `${t(lang, "ui.clear")} ${label}`}
          className="jalali-date-field__clear"
          onClick={() => {
            clear();
            // The button disappears and would take the focus with it.
            inputRef.current?.focus();
          }}
          type="button"
        >
          {t(lang, "ui.clear")}
        </button>
      )}
    </div>
  );
};
