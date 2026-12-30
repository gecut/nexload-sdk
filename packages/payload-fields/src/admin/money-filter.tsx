"use client";

import { useTranslation } from "@payloadcms/ui";
import { useId } from "react";

import { t } from "../i18n/messages.js";
import { type MoneyCurrencyDefinition, type MoneyDisplayOptions, resolveCurrency } from "../money/format-money.js";
import { ExistsSelect } from "./_exists-select.js";
import { type MoneyEntryOptions, moneyEntryText, readMoneyEntry } from "./_money-entry.js";
import { isList, useListCondition } from "./_use-list-condition.js";

type Props = {
  /** The name of the field in the query. */
  name: string
  currency: MoneyCurrencyDefinition
  display: MoneyDisplayOptions
  displayCurrency?: "IRR" | "IRT"
};

/** A comma inside an amount groups its digits, so only one before a space ends it. */
const LIST_SEPARATOR = /[,،]\s+|[;؛]/;

/** The value of a filter for the amounts that a person wrote: minor units of the stored currency, or `null` when one cannot be read. */
function toFilterValue (text: string, operator: string, options: MoneyEntryOptions): string | null {
  const amounts = (isList(operator) ? text.split(LIST_SEPARATOR) : [text]).map((part) => readMoneyEntry(part, options));

  return amounts.includes(null) ? null : Array.from(new Set(amounts)).join();
}

/** The text for a value of the query. A value from a link that is no amount stays as it is. */
function toFilterText (value: string, operator: string, options: MoneyEntryOptions): string {
  const amounts = (isList(operator) ? value.split(",") : [value]).map((amount) => moneyEntryText(Number(amount), options) ?? amount);

  return amounts.join(options.display.digits === "latin" ? ", " : "، ");
}

/** The filter of an amount in the list view of Payload. It reads the text like the input of the field, in the currency that the list shows. */
export function MoneyFilter ({ name, currency, display, displayCurrency, }: Props) {
  const { i18n, t: translate, } = useTranslation();
  const id = useId();
  const options = { currency, display, displayCurrency, };
  const { attach, operator, text, invalid, alerting, enter, settle, } = useListCondition(name, {
    read: (entered, condition) => toFilterValue(entered, condition, options),
    show: (value, condition) => toFilterText(value, condition, options),
    accepts: (value, condition) => (isList(condition) ? value.split(",") : [value]).every((amount) => Number.isSafeInteger(Number(amount))),
  });
  const { label, } = resolveCurrency(displayCurrency ?? currency);

  return (
    <div className="money-filter" ref={attach}>
      {operator === "exists"
        ? <ExistsSelect onEnter={enter} text={text} />
        : (
          <input
            aria-describedby={alerting ? `${id}-invalid` : undefined}
            aria-invalid={invalid}
            aria-label={`${translate("general:enterAValue")} (${label})`}
            className="condition-value-text"
            disabled={!operator}
            inputMode="decimal"
            onBlur={settle}
            onChange={({ target, }) => enter(target.value)}
            placeholder={label}
            value={text}
          />
        )}
      {alerting && <p className="money-filter__error" id={`${id}-invalid`} role="alert">{t(i18n.language, "money.unreadable")}</p>}
    </div>
  );
}
