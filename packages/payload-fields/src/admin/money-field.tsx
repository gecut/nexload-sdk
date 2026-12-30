"use client";

import type { NumberFieldClientProps } from "payload";

import { FieldDescription, FieldError, FieldLabel, useField, useTranslation } from "@payloadcms/ui";
import { type ChangeEvent, useRef, useState } from "react";

import { t } from "../i18n/messages.js";
import { fieldLabel } from "../internal/field-label.js";
import { UNREADABLE_ENTRY } from "../internal/unreadable-entry.js";
import { type MoneyCurrencyDefinition, type MoneyDisplayOptions, resolveCurrency } from "../money/format-money.js";
import { isBlankEntry } from "./_blank-entry.js";
import { fieldBox } from "./_field-box.js";
import { isUnfinishedEntry, moneyEntryText, readMoneyEntry, typesIntoOwnSeparators, withoutSeparators } from "./_money-entry.js";
import { useEntryDraft } from "./_use-entry-draft.js";
import { useMistake } from "./_use-mistake.js";

type Props = { currency: MoneyCurrencyDefinition; display: MoneyDisplayOptions; displayCurrency?: "IRR" | "IRT"; allowNegative: boolean };

export const MoneyFieldComponent = ({
  field, path: providedPath, currency, display, displayCurrency, readOnly: readOnlyProp,
}: NumberFieldClientProps & Props) => {
  // Payload passes only the lock from the permissions as a prop.
  const readOnly = readOnlyProp || field.admin?.readOnly;
  const { i18n, } = useTranslation();
  const { value, setValue, path, showError, errorMessage, disabled, } = useField<number | string | null>({ potentiallyStalePath: providedPath, });
  const draft = useEntryDraft(value);
  // The draft holds separators of the person.
  const [strictDraft, setStrictDraft] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [mistake, setMistake] = useMistake(box);
  const options = { currency, display, displayCurrency, };
  const amountText = typeof value === "number" ? moneyEntryText(value, options) : value ?? "";
  // The number is a stored NaN or fraction, for example from a draft of an older version. An empty input would hide it.
  const unreadable = value === UNREADABLE_ENTRY || amountText === null;
  const valueText = unreadable ? t(i18n.language, "ui.unreadable") : amountText;
  const text = draft.text ?? valueText;
  const alerting = unreadable && (draft.text === null || mistake === "named");
  const inputId = `field-${path.replace(/\./g, "__")}`;
  const errorId = `${inputId}-unreadable`;

  const read = (entered: string, strict: boolean) => isBlankEntry(entered)
    ? null
    : readMoneyEntry(strict ? entered : withoutSeparators(entered), options) ?? UNREADABLE_ENTRY;

  const change = ({ target, nativeEvent, }: ChangeEvent<HTMLInputElement>) => {
    const next = target.value;
    const staysStrict = draft.text !== null && strictDraft;
    const strict = !isBlankEntry(next) && (staysStrict || !typesIntoOwnSeparators(text, next, nativeEvent as InputEvent | undefined));
    const sent = read(next, strict);

    draft.change(next, sent);
    // Undo, for example, brings the text of the field itself back, and then its separators are the own ones again.
    setStrictDraft(strict && !(typeof sent === "number" && moneyEntryText(sent, options) === next));
    if (sent !== UNREADABLE_ENTRY) setMistake("none");
    else setMistake(alerting || !isUnfinishedEntry(next) ? "named" : "unnamed");
    setValue(sent);
  };

  const leave = () => {
    if (draft.text === null) return;
    const amount = read(draft.text, strictDraft);

    if (typeof amount === "string") return;
    draft.settle(amount === null ? "" : moneyEntryText(amount, options) ?? draft.text);
    setStrictDraft(false);
  };

  return (
    <div {...fieldBox("money-field", field.admin, Boolean(showError || alerting))} ref={box}>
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
