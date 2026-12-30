import { formatNumber, normalizeNumberText } from "../digits/index.js";
export type CurrencyUnit = "IRR" | "IRT";
export type Money = Readonly<{ amount: number; unit: CurrencyUnit }>;
export type MoneyRounding = "error" | "floor" | "round" | "ceil";
export const CURRENCY_LABELS_FA: Readonly<Record<CurrencyUnit, string>> = {
  IRR: "ریال",
  IRT: "تومان",
};
function validUnit(unit: unknown): unit is CurrencyUnit {
  return unit === "IRR" || unit === "IRT";
}
export function money(amount: number, unit: CurrencyUnit): Money {
  if (!Number.isSafeInteger(amount) || !validUnit(unit)) throw new RangeError("Invalid amount");

  return Object.freeze({ amount, unit });
}
export function convertMoney(
  value: Money | null | undefined,
  to: CurrencyUnit,
  options: { rounding?: MoneyRounding } = {},
): Money {
  if (!value || typeof value !== "object" || !Number.isSafeInteger(value.amount) || !validUnit(value.unit) || !validUnit(to)) throw new RangeError("Invalid money");
  if (value.unit === to) return money(value.amount, to);
  if (to === "IRR") return money(value.amount * 10, to);
  const amount = value.amount / 10;
  const rounding = options.rounding ?? "error";

  if (rounding === "error" && !Number.isInteger(amount))
    throw new RangeError("Rounding required");

  return money(rounding === "error" ? amount : Math[rounding](amount), to);
}
export function parseMoney(
  input: string | number | null | undefined,
  unit: CurrencyUnit,
): Money | null {
  const text = normalizeNumberText(input);

  if (text === null || text.includes(".")) return null;
  const amount = Number(text);

  return Number.isSafeInteger(amount) ? money(amount, unit) : null;
}
export type MoneyFormatOptions = {
  digits?: "persian" | "latin";
  showUnit?: boolean;
  displayUnit?: CurrencyUnit;
  rounding?: MoneyRounding;
  zeroLabel?: string;
};
/**
 * Writes an amount with its unit. Returns `null` for an invalid amount or unit,
 * for an unknown `displayUnit`, and when the amount in `displayUnit` is beyond
 * the safe integers. Throws `RangeError` only for `rounding: "error"` with an
 * amount that does not divide.
 */
export function formatMoney(
  value: Money | null | undefined,
  options: MoneyFormatOptions = {},
): string | null {
  if (!value || typeof value !== "object" || !Number.isSafeInteger(value.amount) || !validUnit(value.unit)) return null;
  const { displayUnit } = options;

  if (displayUnit && !validUnit(displayUnit)) return null;
  if (value.unit === "IRT" && displayUnit === "IRR" && !Number.isSafeInteger(value.amount * 10)) return null;
  const fallback = options.rounding === undefined && value.unit === "IRR" && displayUnit === "IRT" && value.amount % 10 !== 0;
  const v = displayUnit && !fallback
    ? convertMoney(value, displayUnit, { rounding: options.rounding })
    : value;

  if (v.amount === 0 && options.zeroLabel !== undefined)
    return options.zeroLabel;
  const result = formatNumber(v.amount, { digits: options.digits });

  return options.showUnit === false
    ? result
    : `${result} ${CURRENCY_LABELS_FA[v.unit]}`;
}
