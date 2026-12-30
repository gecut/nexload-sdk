import type { NumberField, NumberFieldSingleValidation } from "payload";

import { number } from "payload/shared";

import type { MoneyCurrency, MoneyDisplayOptions } from "./format-money.js";

import { t } from "../i18n/messages.js";
import { convertEntry } from "../internal/convert-entry.js";
import { readAmountText } from "../internal/normalize-money.js";
import { assertProtected } from "../internal/protect.js";
import { refuseEntry } from "../internal/refuse-entry.js";
import { resolveCurrency } from "./format-money.js";

export type MoneyFieldOptions = {
  name: string
  currency: MoneyCurrency
  minMinorUnits?: number
  maxMinorUnits?: number
  allowNegative?: boolean
  display?: MoneyDisplayOptions
  displayCurrency?: "IRR" | "IRT"
  label?: { fa: string, en: string }
  required?: boolean
  overrides?: Partial<NumberField>
};

export function moneyField (options: MoneyFieldOptions): NumberField {
  const overrides = options.overrides ?? {};

  assertProtected(overrides, options.name, "number", "Money field");
  const currency = resolveCurrency(options.currency);

  if (options.displayCurrency && ((currency.code !== "IRR" && currency.code !== "IRT") || options.displayCurrency === currency.code)) throw new Error("Invalid money display currency.");

  if (
    options.minMinorUnits !== undefined
    && (
      !Number.isSafeInteger(options.minMinorUnits)
      || (
        options.maxMinorUnits !== undefined
        && options.minMinorUnits > options.maxMinorUnits
      )
    )
  ) throw new Error("Invalid money bounds.");
  if (options.maxMinorUnits !== undefined && !Number.isSafeInteger(options.maxMinorUnits)) throw new Error("Invalid money bounds.");
  const consumerValidate = overrides.validate;
  const validate: NumberFieldSingleValidation = (value, args) => {
    const language = args?.req?.i18n?.language;

    if (value === null || value === undefined) {
      if (args?.required ?? options.required ?? overrides.required) return t(language, "required");
    } else {
      if (typeof value !== "number" || !Number.isSafeInteger(value)) return t(language, "money.integer");
      if (!options.allowNegative && value < 0) return t(language, "money.negative");
      if (options.minMinorUnits !== undefined && value < options.minMinorUnits) return t(language, "money.min");
      if (options.maxMinorUnits !== undefined && value > options.maxMinorUnits) return t(language, "money.max");
    }
    const result = number(value, args);

    if (result !== true) return result;

    return consumerValidate ? (consumerValidate as NumberFieldSingleValidation)(value, args) : true;
  };
  // A locale brings its own digits, so the default one would hide `digits: "latin"`.
  const display: MoneyDisplayOptions = {
    ...(options.display?.digits === "latin" ? {} : { locale: "fa-IR" }), digits: "persian", grouping: true, showCurrency: true, ...options.display,
  };

  const shown = { currency, display, displayCurrency: options.displayCurrency, };

  return {
    ...overrides,
    name: options.name,
    type: "number",
    validate,
    label: options.label ?? overrides.label,
    required: options.required ?? overrides.required,
    hooks: { ...overrides.hooks, beforeValidate: [ ...(overrides.hooks?.beforeValidate ?? []), (args) => convertEntry(args, (value, previousValue) => {
      // Payload parseFloat()s API strings before field hooks run, so this only helps direct calls and the values of `locale: "all"`; payloadFieldsPlugin's beforeOperation hook normalizes API strings.
      if (typeof value === "string") {
        if (!value.trim()) return null;

        // A fraction stays a number, so that validation can refuse it.
        return readAmountText(value) ?? refuseEntry(args, "money.integer");
      }
      // For the same reason a text without a number arrives here as NaN.
      if (value === undefined || value === null || Number.isFinite(value)) return value;
      // An older version may have stored NaN. Payload copies a stored group or row into a save that does not touch it.
      if (Object.is(value, previousValue)) return value;

      return refuseEntry(args, "money.integer");
    }) ] },
    admin: {
      ...overrides.admin,
      components: {
        ...overrides.admin?.components,
        Cell: { path: "@nexload-sdk/payload-fields/admin/money-cell#MoneyCell", clientProps: shown },
        // The filter of Payload would send the text as minor units of the stored currency, which the list does not show.
        ...(overrides.admin?.components?.Filter === undefined
          ? { Filter: { path: "@nexload-sdk/payload-fields/admin/money-filter#MoneyFilter", clientProps: { name: options.name, ...shown }, }, }
          : {}),
        Field: {
          path: "@nexload-sdk/payload-fields/admin/money-field#MoneyFieldComponent",
          clientProps: { ...shown, allowNegative: options.allowNegative ?? false },
        },
      },
    },
    custom: { ...overrides.custom, nexload: { ...(overrides.custom?.nexload as object), money: currency, }, },
  } as NumberField;
}

export * from "./format-money.js";
