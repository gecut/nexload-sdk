import { convertMoney, money } from "@nexload-sdk/persian/money";

import type { MoneyCurrencyDefinition } from "../money/format-money.js";

/** The stored amount in the currency of a list, rounded to it; null when the number is no amount or gets too large. */
export function toShownAmount (value: number, currency: MoneyCurrencyDefinition, displayCurrency?: "IRR" | "IRT"): number | null {
  if (!Number.isSafeInteger(value)) return null;
  if (!displayCurrency) return value;
  if (displayCurrency === "IRR" && !Number.isSafeInteger(value * 10)) return null;

  return convertMoney(money(value, currency.code as "IRR" | "IRT"), displayCurrency, { rounding: "round", }).amount;
}

/**
 * A page from right to left would draw the minus of Latin digits behind them. An invisible mark keeps it in front, as in
 * the Persian text of an amount.
 */
export function keepMinusInFront (text: string): string {
  return text.startsWith("-") ? `\u200e${text}` : text;
}
