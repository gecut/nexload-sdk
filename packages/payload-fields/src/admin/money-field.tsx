"use client";

import type { NumberFieldClientProps } from "payload";

import { FieldDescription, FieldError, FieldLabel, useField, useTranslation } from "@payloadcms/ui";
import { useEffect, useRef, useState } from "react";

import { convertMoney, money } from "@nexload-sdk/persian/money";

import { t } from "../i18n/messages.js";
import { UNREADABLE_ENTRY } from "../internal/unreadable-entry.js";
import { formatMoney, type MoneyCurrencyDefinition, type MoneyDisplayOptions, parseMoneyToMinorUnits, resolveCurrency } from "../money/format-money.js";
import { toShownAmount } from "./_shown-amount.js";

type Props = { currency: MoneyCurrencyDefinition; display: MoneyDisplayOptions; displayCurrency?: "IRR" | "IRT"; allowNegative: boolean };
// Somebody who edits a grouped amount leaves its separators in the wrong place until the blur.
const withoutSeparators = (text: string) => text.replace(/[٬،,\s]/g, "");
export const MoneyFieldComponent = ({ field, path: providedPath, currency, display, displayCurrency, readOnly }: NumberFieldClientProps & Props) => {
  const { i18n } = useTranslation();
  const { value, setValue, path, showError, errorMessage, disabled } = useField<number | string | null>({ potentiallyStalePath: providedPath });
  // Payload passes only the lock from the permissions as a prop.
  const locked = readOnly || field.admin?.readOnly || disabled;
  const [input, setInput] = useState("");
  const lastSetValue = useRef<{ value: number | string | null } | null>(null);
  const shownCurrency = displayCurrency ?? currency;
  const inputCurrency = displayCurrency === "IRT" && currency.code === "IRR"
    ? { ...resolveCurrency(shownCurrency), fractionDigits: 1 }
    : resolveCurrency(shownCurrency);
  const shownAmount = typeof value === "number" ? toShownAmount(value, currency, displayCurrency) : null;
  // The number is a stored NaN or fraction, for example from a draft of an older version. An empty input would hide it.
  const unreadable = value === UNREADABLE_ENTRY || (typeof value === "number" && shownAmount === null);
  const inputId = `field-${path.replace(/\./g, "__")}`;
  const unreadableWord = t(i18n.language, "ui.unreadable");
  const errorId = `${inputId}-unreadable`;
  useEffect(() => {
    if (lastSetValue.current && Object.is(lastSetValue.current.value, value)) return;
    lastSetValue.current = null;
    if (unreadable) setInput(unreadableWord);
    else setInput(typeof value === "string" ? value : formatMoney(shownAmount, shownCurrency, { ...display, showCurrency: false }) ?? "");
  }, [display, shownAmount, shownCurrency, unreadable, unreadableWord, value]);
  const change = (next: string) => {
    setInput(next);
    let nextValue: number | string | null = null;

    if (next.trim()) {
      try {
        const parsed = parseMoneyToMinorUnits(withoutSeparators(next), inputCurrency);
        nextValue = displayCurrency === "IRT" && currency.code === "IRR"
          ? parsed
          : displayCurrency ? convertMoney(money(parsed, displayCurrency), currency.code as "IRR" | "IRT").amount : parsed;
      } catch {
        // A typing mistake is not an error to log: the server refuses the save and names the field.
        nextValue = UNREADABLE_ENTRY;
      }
    }
    lastSetValue.current = { value: nextValue };
    setValue(nextValue);
  };
  const blur = () => {
    try {
      const parsed = parseMoneyToMinorUnits(withoutSeparators(input), inputCurrency);
      setInput(formatMoney(parsed, inputCurrency, { ...display, showCurrency: false }) ?? "");
    } catch { /* Preserve invalid input for validation. */ }
  };

  return <div className={`field-type money-field${showError || unreadable ? " error" : ""}`}>
    <FieldLabel htmlFor={inputId} path={path} label={field.label} required={field.required} localized={field.localized} />
    {/* FieldError also reads the error of its path from the form state, so an unreadable amount takes the path away. */}
    <FieldError path={unreadable ? "" : path} message={errorMessage} showError={showError && !unreadable} />
    <input aria-describedby={unreadable ? errorId : undefined} aria-invalid={Boolean(unreadable || showError)} id={inputId} inputMode="decimal" onChange={(event) => change(event.target.value)} onBlur={blur} readOnly={locked} value={input} />
    <span>{resolveCurrency(shownCurrency).label}</span>
    {unreadable && <p id={errorId} role="alert">{t(i18n.language, "money.unreadable")}</p>}
    <FieldDescription path={path} description={field.admin?.description} />
  </div>;
};
