"use client";

import type { DateFieldClientProps } from "payload";

import {
  FieldDescription,
  FieldError,
  FieldLabel,
  useField,
  useTranslation,
} from "@payloadcms/ui";
import { type MouseEvent, useCallback, useEffect, useRef, useState } from "react";

import {
  formatJalaliPattern,
  parseJalaliDate,
  TEHRAN_TIME_ZONE,
  toJalali,
  toValidDate,
} from "@nexload-sdk/persian/date";

import type { JalaliPickerAppearance } from "../date/picker-types.js";

import { jalaliParts } from "../date/date-text.js";
import { formatJalaliDate, type JalaliDateDisplayOptions } from "../date/format-date.js";
import { toStoredJalaliInstant } from "../date/stored-instant.js";
import { type Language, resolveLanguage, t } from "../i18n/messages.js";
import { fieldLabel } from "../internal/field-label.js";
import { UNREADABLE_ENTRY } from "../internal/unreadable-entry.js";
import { fieldBox } from "./_field-box.js";
import { JalaliCalendar } from "./_jalali-calendar.js";
import { useEntryDraft } from "./_use-entry-draft.js";
import { useMistake } from "./_use-mistake.js";
import "./jalali-calendar.css";

type Props = {
  appearance: JalaliPickerAppearance
  display: JalaliDateDisplayOptions
  timeZone?: string
  calendarYearsAhead?: number
  /** ISO text of the first and the last allowed instant. */
  min?: string
  max?: string
};

type CalendarSide = "above" | "below";

const DATE_FORMAT = "yyyy/MM/dd";
const TIME_FORMAT = "HH:mm";
const FORMATS: Record<JalaliPickerAppearance, string> = {
  dayOnly: DATE_FORMAT,
  monthOnly: DATE_FORMAT,
  dayAndTime: `${DATE_FORMAT} ${TIME_FORMAT}`,
  timeOnly: TIME_FORMAT,
};

/** Only parts of a date or a time, so the rest may still come. */
const UNFINISHED = /^[\d۰-۹٠-٩/:\s\p{Cf}-]*$/u;

/** An example of the text that the input reads. It must not depend on the clock: the server prints it too. */
function exampleText (appearance: JalaliPickerAppearance, digits: "persian" | "latin"): string {
  const [day, time] = digits === "latin" ? ["1405/01/31", "14:30"] : ["۱۴۰۵/۰۱/۳۱", "۱۴:۳۰"];

  return FORMATS[appearance].replace(DATE_FORMAT, day).replace(TIME_FORMAT, time);
}

const refuseUnreadable = (language: Language) => (value: string | null | undefined): string | true =>
  value === UNREADABLE_ENTRY ? t(language, "date.invalid") : true;
// `useField` checks again for each new function, so each language has a lasting one.
const VALIDATE = { fa: refuseUnreadable("fa"), en: refuseUnreadable("en"), };

/** Two texts of one instant are the same date for the draft of the person. */
function instantKey (value: string | null | undefined): number | string | null {
  const time = typeof value === "string" ? Date.parse(value) : NaN;

  return Number.isNaN(time) ? value ?? null : time;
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
  calendarYearsAhead = 0, min, max, readOnly: readOnlyProp,
}: DateFieldClientProps & Props) => {
  // Payload passes only the lock from the permissions as a prop.
  const readOnly = readOnlyProp || field.admin?.readOnly;
  const { i18n, } = useTranslation();
  const lang = resolveLanguage(i18n.language);
  const box = useRef<HTMLDivElement>(null);
  const [mistake, setMistake] = useMistake(box);
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<CalendarSide>("below");
  const swallowFurtherClicks = useSwallowedClicks();
  const control = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const openingClicksGoOn = useRef(false);
  const lastActionWasTouch = useRef(false);
  const { value, initialValue, setValue, path, showError, errorMessage, disabled, } = useField<string | null>({
    potentiallyStalePath: providedPath,
    validate: VALIDATE[lang],
  });
  const draft = useEntryDraft(instantKey(value));
  const unreadable = value === UNREADABLE_ENTRY;
  // The message stands above the input, so it must not come and go with each key of a date.
  const alerting = unreadable && (draft.text === null || mistake === "named" || Boolean(showError));
  // Payload unmounts the field of a hidden tab, so after a remount only the initial value is left to read.
  const [lastReadable, setLastReadable] = useState(unreadable ? initialValue : value);

  if (!unreadable && lastReadable !== value) setLastReadable(value);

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
  const readable = unreadable ? lastReadable : value;
  const locked = readOnly || disabled;
  const digits = display.digits ?? "persian";
  const inputText = (date: string | null | undefined) => formatJalaliPattern(date, FORMATS[appearance], { timeZone, digits, });
  const parts = jalaliParts(readable, timeZone);
  const valueText = readOnly ? formatJalaliDate(value, display) : draft.text ?? inputText(value);
  const text = valueText ?? (unreadable ? t(lang, "ui.unreadable") : "");
  const inputId = `field-${path.replace(/\./g, "__")}`;
  const label = fieldLabel(field.label, i18n);
  const errorId = `${inputId}-invalid`;
  const calendarId = `${inputId}-calendar`;
  const hasCalendar = appearance !== "timeOnly";

  const openCalendar = () => {
    if (open || !hasCalendar || locked) return;
    openingClicksGoOn.current = true;
    lastActionWasTouch.current = false;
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

  /** The form gives the value back one render late or later, so the text goes to the draft as well. */
  const enter = (entered: string, next: string | null) => {
    draft.change(entered, instantKey(next));
    if (next !== UNREADABLE_ENTRY) setMistake("none");
    else setMistake(alerting || !UNFINISHED.test(entered) ? "named" : "unnamed");
    setValue(next);
  };

  const read = (entered: string): string | null => {
    if (!entered.trim()) return null;
    const currentDay = appearance === "timeOnly" ? formatJalaliPattern(parts ? readable : new Date(), DATE_FORMAT, { timeZone, }) : null;

    return parseInput(entered, appearance, timeZone, currentDay) ?? UNREADABLE_ENTRY;
  };

  const leave = () => {
    if (draft.text === null) return;
    const entered = read(draft.text);

    if (entered !== UNREADABLE_ENTRY) draft.settle(inputText(entered) ?? "");
  };

  const chooseDay = (picked: { year: number, month: number, day: number }, clicks: number) => {
    const next = toStoredJalaliInstant({ ...picked, hour: parts?.hour, minute: parts?.minute, }, appearance, timeZone);

    enter(inputText(next) ?? "", next);
    // Only the clicks of a mouse go on. A key and assistive technology have the count zero.
    swallowFurtherClicks(clicks > 0 && !lastActionWasTouch.current);
    // In the input, the focus would open the keyboard of a phone again.
    closeCalendar(lastActionWasTouch.current ? control.current : inputRef.current);
  };

  return (
    <div {...fieldBox("jalali-date-field", field.admin, Boolean(showError || alerting))} ref={box}>
      <FieldLabel htmlFor={inputId} label={field.label} localized={field.localized} path={path} required={field.required} />
      {/* FieldError also reads the error of its path from the form state, so an unreadable entry takes the path away. */}
      <FieldError message={errorMessage} path={alerting ? "" : path} showError={showError && !alerting} />
      {alerting && <p className="jalali-date-field__error" id={errorId} role="alert">{t(lang, "date.invalid")}</p>}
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
              aria-describedby={alerting ? errorId : undefined}
              aria-expanded={hasCalendar ? open : undefined}
              aria-haspopup={hasCalendar ? "dialog" : undefined}
              aria-invalid={Boolean(alerting || showError)}
              className="jalali-date-field__input"
              id={inputId}
              onBlur={leave}
              onChange={({ target, }) => enter(target.value, read(target.value))}
              onClick={openCalendar}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") openCalendar();
              }}
              placeholder={fieldLabel(field.admin?.placeholder, i18n) ?? exampleText(appearance, lang === "en" ? "latin" : digits)}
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
                <JalaliCalendar
                  appearance={appearance}
                  digits={digits}
                  disabled={locked}
                  max={max ? new Date(max) : undefined}
                  min={min ? new Date(min) : undefined}
                  onPick={chooseDay}
                  timeZone={timeZone}
                  value={toValidDate(readable, { timeZone, })}
                  yearsAhead={calendarYearsAhead}
                />
              </div>
            )}
          </div>
        )}
      <FieldDescription description={field.admin?.description} path={path} />
      {!readOnly && value && (
        <button
          aria-label={label && `${t(lang, "ui.clear")} ${label}`}
          className="jalali-date-field__clear"
          disabled={disabled}
          onClick={() => {
            enter("", null);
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
