"use client";

import type { NumberFieldClientProps } from "payload";

import { FieldDescription, FieldError, FieldLabel, useField, useTranslation } from "@payloadcms/ui";
import { type ChangeEvent, useState } from "react";

import { t } from "../i18n/messages.js";
import { fieldLabel } from "../internal/field-label.js";
import { UNREADABLE_ENTRY } from "../internal/unreadable-entry.js";
import { type MoneyCurrencyDefinition, type MoneyDisplayOptions, resolveCurrency } from "../money/format-money.js";
import { fieldBox } from "./_field-box.js";
import { isBlankEntry, isUnfinishedEntry, moneyEntryText, readMoneyEntry, typesIntoOwnSeparators, withoutSeparators } from "./_money-entry.js";
import { useEntryDraft } from "./_use-entry-draft.js";

type Props = { currency: MoneyCurrencyDefinition; display: MoneyDisplayOptions; displayCurrency?: "IRR" | "IRT"; allowNegative: boolean };

export const MoneyFieldComponent = ({
  field, path: providedPath, currency, display, displayCurrency, readOnly: readOnlyProp,
}: NumberFieldClientProps & Props) => {
  // Payload passes only the lock from the permissions as a prop.
  const readOnly = readOnlyProp || field.admin?.readOnly;
  const { i18n, } = useTranslation();
  const { value, setValue, path, showError, errorMessage, disabled, } = useField<number | string | null>({ potentiallyStalePath: providedPath, });
  const draft = useEntryDraft(value);
  // `strict`: the draft holds separators of the person. `reported`: its mistake was named and stays named until it is gone.
  const [entry, setEntry] = useState({ strict: false, reported: false, });
  const options = { currency, display, displayCurrency, };
  const amountText = typeof value === "number" ? moneyEntryText(value, options) : value ?? "";
  // The number is a stored NaN or fraction, for example from a draft of an older version. An empty input would hide it.
  const unreadable = value === UNREADABLE_ENTRY || amountText === null;
  const valueText = unreadable ? t(i18n.language, "ui.unreadable") : amountText;
  const text = draft.text ?? valueText;
  const alerting = unreadable && (draft.text === null || entry.reported);
  const inputId = `field-${path.replace(/\./g, "__")}`;
  const errorId = `${inputId}-unreadable`;

  const read = (entered: string, strict: boolean) => isBlankEntry(entered)
    ? null
    : readMoneyEntry(strict ? entered : withoutSeparators(entered), options) ?? UNREADABLE_ENTRY;

  const change = ({ target, nativeEvent, }: ChangeEvent<HTMLInputElement>) => {
    const next = target.value;
    const staysStrict = draft.text !== null && entry.strict;
    const strict = !isBlankEntry(next) && (staysStrict || !typesIntoOwnSeparators(text, next, nativeEvent as InputEvent | undefined));
    const sent = read(next, strict);

    draft.change(next, sent);
    setEntry({ strict, reported: alerting || !isUnfinishedEntry(next), });
    setValue(sent);
  };

  const leave = () => {
    if (draft.text === null) return;
    const amount = read(draft.text, entry.strict);

    if (typeof amount === "string") {
      setEntry({ strict: entry.strict, reported: true, });

      return;
    }
    draft.settle(amount === null ? "" : moneyEntryText(amount, options) ?? draft.text);
    setEntry({ strict: false, reported: false, });
  };

  return (
    <div {...fieldBox("money-field", field.admin, Boolean(showError || alerting))}>
      <FieldLabel htmlFor={inputId} label={field.label} localized={field.localized} path={path} required={field.required} />
      {/* FieldError also reads the error of its path from the form state, so an unreadable amount takes the path away. */}
      <FieldError message={errorMessage} path={alerting ? "" : path} showError={showError && !alerting} />
      {alerting && <p className="money-field__error" id={errorId} role="alert">{t(i18n.language, "money.unreadable")}</p>}
      {readOnly
        ? <span className="money-field__text" id={inputId}>{valueText || "—"}</span>
        : (
          <input
            aria-describedby={alerting ? errorId : undefined}
            aria-invalid={Boolean(alerting || showError)}
            id={inputId}
            inputMode="decimal"
            onBlur={leave}
            onChange={change}
            placeholder={fieldLabel(field.admin?.placeholder, i18n)}
            readOnly={disabled}
            value={text}
          />
        )}
      <span className="money-field__currency">{resolveCurrency(displayCurrency ?? currency).label}</span>
      <FieldDescription description={field.admin?.description} path={path} />
    </div>
  );
};
