"use client";

import type { DateFieldClientProps } from "payload";

import {
  FieldDescription,
  FieldError,
  FieldLabel,
  useField,
  useTranslation,
} from "@payloadcms/ui";
import { useRef, useState } from "react";

import {
  formatJalaliPattern,
  parseJalaliDate,
  TEHRAN_TIME_ZONE,
  toJalali,
  toValidDate,
} from "@nexload-sdk/persian/date";

import type { JalaliPickerAppearance } from "../date/picker-types.js";

import { jalaliParts, plainDateText, startsWithJalaliYear } from "../date/date-text.js";
import { formatJalaliDate, type JalaliDateDisplayOptions } from "../date/format-date.js";
import { toStoredJalaliInstant } from "../date/stored-instant.js";
import { type Language, resolveLanguage, t } from "../i18n/messages.js";
import { fieldLabel } from "../internal/field-label.js";
import { UNREADABLE_ENTRY } from "../internal/unreadable-entry.js";
import { fieldBox } from "./_field-box.js";
import { DATE_FORMAT, DATE_FORMATS, exampleText, JalaliDateInput, UNFINISHED_DATE } from "./_jalali-date-input.js";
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

const refuseUnreadable = (language: Language) => (value: string | null | undefined): string | true =>
  value === UNREADABLE_ENTRY ? t(language, "date.invalid") : true;
// `useField` checks again for each new function, so each language has a lasting one.
const VALIDATE = { fa: refuseUnreadable("fa"), en: refuseUnreadable("en"), };

/** Two texts of one instant are the same date for the draft of the person. */
function instantKey (value: string | null | undefined): number | string | null {
  const time = typeof value === "string" ? Date.parse(value) : NaN;

  return Number.isNaN(time) ? value ?? null : time;
}

function parseInput (
  text: string, appearance: JalaliPickerAppearance, timeZone: string, currentDay: string | null
): string | null {
  const [dayText, timeText, extra] = plainDateText(text).split(/\s+/);
  const day = appearance === "timeOnly" ? currentDay : dayText;
  const time = appearance === "timeOnly" ? dayText : timeText;

  if (extra || !day || (appearance === "timeOnly" && timeText)) return null;
  const hasTime = appearance === "dayAndTime" || appearance === "timeOnly";

  if (hasTime !== Boolean(time)) return null;
  // `2025/09/24` is a Gregorian date, not the Jalali year 2025. The day of a `timeOnly` value is not from the person.
  if (appearance !== "timeOnly" && !startsWithJalaliYear(day)) return null;

  // Month-only input needs calendar parts before applying the target timezone.
  const parsed = parseJalaliDate(day, { timeZone: appearance === "monthOnly" ? "UTC" : timeZone, time, });

  if (!parsed) return null;

  return appearance === "monthOnly"
    ? toStoredJalaliInstant(toJalali(parsed, { timeZone: "UTC", }), appearance, timeZone)
    : parsed.toISOString();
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
  const inputRef = useRef<HTMLInputElement>(null);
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

  // An unreadable text must not cost the day or the time that the field already had.
  const readable = unreadable ? lastReadable : value;
  const locked = readOnly || disabled;
  const digits = display.digits ?? "persian";
  const inputText = (date: string | null | undefined) => formatJalaliPattern(date, DATE_FORMATS[appearance], { timeZone, digits, });
  const parts = jalaliParts(readable, timeZone);
  const valueText = readOnly ? formatJalaliDate(value, display) : draft.text ?? inputText(value);
  const text = valueText ?? (unreadable ? t(lang, "ui.unreadable") : "");
  const inputId = `field-${path.replace(/\./g, "__")}`;
  const label = fieldLabel(field.label, i18n);
  const errorId = `${inputId}-invalid`;

  /** The form gives the value back one render late or later, so the text goes to the draft as well. */
  const enter = (entered: string, next: string | null) => {
    draft.change(entered, instantKey(next));
    if (next !== UNREADABLE_ENTRY) setMistake("none");
    else setMistake(alerting || !UNFINISHED_DATE.test(entered) ? "named" : "unnamed");
    setValue(next);
  };

  const read = (entered: string): string | null => {
    if (!plainDateText(entered)) return null;
    const currentDay = appearance === "timeOnly" ? formatJalaliPattern(parts ? readable : new Date(), DATE_FORMAT, { timeZone, }) : null;

    return parseInput(entered, appearance, timeZone, currentDay) ?? UNREADABLE_ENTRY;
  };

  const leave = () => {
    if (draft.text === null) return;
    const entered = read(draft.text);

    if (entered !== UNREADABLE_ENTRY) draft.settle(inputText(entered) ?? "");
  };

  const chooseDay = (picked: { year: number, month: number, day: number }) => {
    const next = toStoredJalaliInstant({ ...picked, hour: parts?.hour, minute: parts?.minute, }, appearance, timeZone);

    enter(inputText(next) ?? "", next);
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
          <JalaliDateInput
            appearance={appearance}
            calendar={{
              max: max ? new Date(max) : undefined,
              min: min ? new Date(min) : undefined,
              value: toValidDate(readable, { timeZone, }),
              yearsAhead: calendarYearsAhead,
            }}
            describedBy={alerting ? errorId : undefined}
            digits={digits}
            id={inputId}
            inputRef={inputRef}
            invalid={Boolean(alerting || showError)}
            locked={locked}
            onEnter={(entered) => enter(entered, read(entered))}
            onLeave={leave}
            onPick={chooseDay}
            placeholder={fieldLabel(field.admin?.placeholder, i18n) ?? exampleText(appearance, lang === "en" ? "latin" : digits)}
            text={text}
            timeZone={timeZone}
          />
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
