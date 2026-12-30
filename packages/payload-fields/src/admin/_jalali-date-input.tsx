import type { ComponentProps, MouseEvent, RefObject } from "react";

import { useTranslation } from "@payloadcms/ui";
import { useCallback, useEffect, useRef, useState } from "react";

import type { JalaliPickerAppearance } from "../date/picker-types.js";

import { t } from "../i18n/messages.js";
import { JalaliCalendar } from "./_jalali-calendar.js";

type JalaliDay = { year: number, month: number, day: number };

type Props = {
  appearance: JalaliPickerAppearance
  timeZone: string
  digits: "persian" | "latin"
  id: string
  /** Only for an input without a label of its own. */
  label?: string
  className?: string
  text: string
  placeholder: string
  invalid: boolean
  describedBy?: string
  /** The text can be read but not changed. */
  locked?: boolean
  disabled?: boolean
  calendar: Pick<ComponentProps<typeof JalaliCalendar>, "value" | "min" | "max" | "yearsAhead">
  inputRef: RefObject<HTMLInputElement | null>
  onEnter: (text: string) => void
  onLeave: () => void
  onPick: (picked: JalaliDay) => void
};

type CalendarSide = "above" | "below";

export const DATE_FORMAT = "yyyy/MM/dd";
const TIME_FORMAT = "HH:mm";
export const DATE_FORMATS: Record<JalaliPickerAppearance, string> = {
  dayOnly: DATE_FORMAT,
  monthOnly: DATE_FORMAT,
  dayAndTime: `${DATE_FORMAT} ${TIME_FORMAT}`,
  timeOnly: TIME_FORMAT,
};

/** Only parts of a date or a time, so the rest may still come. */
export const UNFINISHED_DATE = /^[\d۰-۹٠-٩/:\s\p{Cf}-]*$/u;

/** An example of the text that the input reads. It must not depend on the clock: the server prints it too. */
export function exampleText (appearance: JalaliPickerAppearance, digits: "persian" | "latin"): string {
  const [day, time] = digits === "latin" ? ["1405/01/31", "14:30"] : ["۱۴۰۵/۰۱/۳۱", "۱۴:۳۰"];

  return DATE_FORMATS[appearance].replace(DATE_FORMAT, day).replace(TIME_FORMAT, time);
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

/**
 * The text input of a Jalali date with its calendar. The component around it knows what the text means.
 * The entry that uses it imports `./jalali-calendar.css`.
 */
export function JalaliDateInput ({
  appearance, timeZone, digits, id, label, className = "jalali-date-field__input", text, placeholder, invalid, describedBy, locked, disabled, calendar, inputRef, onEnter, onLeave, onPick,
}: Props) {
  const language = useTranslation().i18n.language;
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<CalendarSide>("below");
  const swallowFurtherClicks = useSwallowedClicks();
  const control = useRef<HTMLDivElement>(null);
  const openingClicksGoOn = useRef(false);
  const lastActionWasTouch = useRef(false);
  const calendarId = `${id}-calendar`;
  const hasCalendar = appearance !== "timeOnly";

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
      setOpen(false);
      inputRef.current?.focus();
    };

    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    window.addEventListener("keydown", closeOnEscape, { capture: true, });

    return () => {
      window.removeEventListener("keydown", closeOnEscape, { capture: true, });
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open, inputRef]);

  const openCalendar = () => {
    if (open || !hasCalendar || locked || disabled) return;
    openingClicksGoOn.current = true;
    lastActionWasTouch.current = false;
    setSide("below");
    setOpen(true);
  };

  // React calls this once, when the calendar appears and before the browser paints it. The page itself must never scroll
  // to the calendar: that would put something else under the pointer between two clicks.
  const placeCalendar = useCallback((calendar: HTMLDivElement | null) => {
    if (calendar && inputRef.current) setSide(calendarSide(inputRef.current, calendar));
  }, [inputRef]);

  // The calendar touches the input, so a hand that moves a little during a double click can cross the edge between them.
  // Above the input the second click would then choose a day of the last row. `detail` counts the clicks; a new one starts at one.
  const isOpeningClick = ({ detail, }: MouseEvent) => {
    if (detail <= 1) openingClicksGoOn.current = false;

    return openingClicksGoOn.current;
  };

  const chooseDay = (picked: JalaliDay, clicks: number) => {
    onPick(picked);
    // Only the clicks of a mouse go on. A key and assistive technology have the count zero.
    swallowFurtherClicks(clicks > 0 && !lastActionWasTouch.current);
    // In the input, the focus would open the keyboard of a phone again.
    (lastActionWasTouch.current ? control : inputRef).current?.focus();
    setOpen(false);
  };

  return (
    <div
      className="jalali-date-field__control"
      ref={control}
      style={{ position: "relative", outline: "none", }}
      // Takes the focus after a day was chosen with a finger.
      tabIndex={-1}
    >
      <input
        aria-controls={open ? calendarId : undefined}
        aria-describedby={describedBy}
        aria-expanded={hasCalendar ? open : undefined}
        aria-haspopup={hasCalendar ? "dialog" : undefined}
        aria-invalid={invalid}
        aria-label={label}
        className={className}
        disabled={disabled}
        id={id}
        onBlur={onLeave}
        onChange={({ target, }) => onEnter(target.value)}
        onClick={openCalendar}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") openCalendar();
        }}
        placeholder={placeholder}
        readOnly={locked}
        ref={inputRef}
        role={hasCalendar ? "combobox" : undefined}
        type="text"
        value={text}
      />
      {open && (
        <div
          aria-label={t(language, "ui.calendar")}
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
            {...calendar}
            appearance={appearance}
            digits={digits}
            disabled={locked}
            onPick={chooseDay}
            timeZone={timeZone}
          />
        </div>
      )}
    </div>
  );
}
