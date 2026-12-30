import { convertMoney, money } from "@nexload-sdk/persian/money";

import { formatMoney, IRT, type MoneyCurrencyDefinition, type MoneyDisplayOptions, parseMoneyToMinorUnits, resolveCurrency } from "../money/format-money.js";
import { keepMinusInFront } from "./_shown-amount.js";

export type MoneyEntryOptions = {
  currency: MoneyCurrencyDefinition
  display: MoneyDisplayOptions
  displayCurrency?: "IRR" | "IRT"
};

/** What an input event says about the edit. A program that fills an input may leave it out. */
type Edit = { inputType?: string, data?: string | null };

/** One toman is ten rials, so an amount in rials has one decimal in toman and never needs rounding. */
const EXACT_IRT: MoneyCurrencyDefinition = { ...IRT, fractionDigits: 1, };
// The group separators that `parseMoneyToMinorUnits` reads.
const SEPARATORS = /[,٬،\p{Zs}]/gu;
const BLANK = /^[\s\p{Cf}]*$/u;
const UNFINISHED = /^[\d۰-۹٠-٩,٬،.٫\s\p{Cf}\u2212\u2013-]*$/u;

export const withoutSeparators = (text: string): string => text.replace(SEPARATORS, "");
/** Nothing to see: an input that somebody clears can keep the invisible mark in front of the minus. */
export const isBlankEntry = (text: string): boolean => BLANK.test(text);
/** Only parts of an amount, so the rest may still come. */
export const isUnfinishedEntry = (text: string): boolean => UNFINISHED.test(text);

const showsRialsInToman = ({ currency, displayCurrency, }: MoneyEntryOptions) => displayCurrency === "IRT" && currency.code === "IRR";

/** The amount that this text names exactly, in the smallest unit of the field; `null` when it names none. */
export function readMoneyEntry (text: string, options: MoneyEntryOptions): number | null {
  const { currency, displayCurrency, } = options;

  try {
    if (showsRialsInToman(options)) return parseMoneyToMinorUnits(text, EXACT_IRT) + 0;
    const amount = parseMoneyToMinorUnits(text, displayCurrency ?? currency);

    // The zero takes the sign from "-0".
    return (displayCurrency ? convertMoney(money(amount, displayCurrency), currency.code as "IRR" | "IRT").amount : amount) + 0;
  } catch {
    // A typing mistake is not an error to log: the input names it, and the server refuses the save.
    return null;
  }
}

/** The number and the currency to print. Whole tomans have no decimal. */
function shownMoney (value: number, options: MoneyEntryOptions): [number, MoneyCurrencyDefinition] {
  if (showsRialsInToman(options)) return value % 10 ? [value, EXACT_IRT] : [value / 10, IRT];

  return options.displayCurrency ? [value * 10, resolveCurrency(options.displayCurrency)] : [value, options.currency];
}

/** Digits and a point only. The formats divide first, and that rounds the last digit of an amount near the safe limit. */
function plainText (amount: number, { fractionDigits, }: MoneyCurrencyDefinition): string {
  const digits = String(Math.abs(amount)).padStart(fractionDigits + 1, "0");
  const point = digits.length - fractionDigits;

  return `${amount < 0 ? "-" : ""}${digits.slice(0, point)}${fractionDigits ? `.${digits.slice(point)}` : ""}`;
}

/**
 * The text of a stored amount for the input. It always reads back to the same amount, so an edit that is undone changes
 * nothing. `null` when the number is no amount or gets too large in the shown currency.
 */
export function moneyEntryText (value: number, options: MoneyEntryOptions): string | null {
  if (!Number.isSafeInteger(value)) return null;
  const [amount, currency] = shownMoney(value, options);

  if (!Number.isSafeInteger(amount)) return null;
  const display = { ...options.display, showCurrency: false, };

  // Some locales write a point between groups or groups of two digits, which the input would read in another way.
  for (const candidate of [display, { ...display, locale: undefined, }]) {
    const text = formatMoney(amount, currency, candidate);

    if (text !== null && readMoneyEntry(text, options) === value) return keepMinusInFront(text);
  }

  return keepMinusInFront(plainText(amount, currency));
}

/**
 * Do all group separators in `next` come from the field? Then an edit only moved them out of place, and they carry no
 * meaning. A separator that the person typed or pasted can stand for a decimal point, so it must be read as it is.
 * Without the word of the browser only one new character or a deletion is safe to tell from a paste.
 */
export function typesIntoOwnSeparators (previous: string, next: string, { inputType, data, }: Edit = {}): boolean {
  // While a keyboard composes, `data` repeats the text around the new character.
  if (inputType && inputType !== "insertCompositionText") {
    return inputType.startsWith("delete") || (typeof data === "string" && withoutSeparators(data) === data);
  }
  const shorter = Math.min(previous.length, next.length);
  let start = 0;
  let end = 0;

  while (start < shorter && previous[start] === next[start]) start++;
  while (end < shorter - start && previous[previous.length - 1 - end] === next[next.length - 1 - end]) end++;
  const inserted = next.slice(start, next.length - end);

  return !inserted || (inserted.length === 1 && start + end === previous.length && withoutSeparators(inserted) === inserted);
}
