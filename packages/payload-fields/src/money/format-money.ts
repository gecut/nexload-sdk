import { formatNumber, toEnglishDigits } from "@nexload-sdk/persian/digits";

export type MoneyCurrencyDefinition = {
  code: string
  label: string
  fractionDigits: number
};
export type MoneyCurrency = "IRR" | "IRT" | MoneyCurrencyDefinition;
export type MoneyDisplayOptions = {
  locale?: string
  digits?: "persian" | "latin"
  grouping?: boolean
  showCurrency?: boolean
};

export const IRR: Readonly<MoneyCurrencyDefinition> = { code: "IRR", label: "ریال", fractionDigits: 0, };
export const IRT: Readonly<MoneyCurrencyDefinition> = { code: "IRT", label: "تومان", fractionDigits: 0, };

export function resolveCurrency (currency: MoneyCurrency): MoneyCurrencyDefinition {
  const result = currency === "IRR" ? IRR : currency === "IRT" ? IRT : currency;

  if (
    !result.code.trim()
    || !result.label.trim()
    || !Number.isInteger(result.fractionDigits)
    || result.fractionDigits < 0
    || result.fractionDigits > 20
  ) throw new Error("Invalid money currency definition.");

  return result;
}

function normalizedNumber (value: string): string {
  return toEnglishDigits(value.trim()).replace(/[٬,\s]/g, "").replace(/٫/g, ".");
}

export function parseMoneyToMinorUnits (
  input: string, currency: MoneyCurrency
): number {
  const definition = resolveCurrency(currency);
  const value = normalizedNumber(input);

  if (!(/^-?\d+(?:\.\d+)?$/).test(value)) throw new TypeError("Invalid money input.");
  const negative = value.startsWith("-");
  const [
    whole,
    fraction = ""
  ] = (negative ? value.slice(1) : value).split(".");

  if (fraction.length > definition.fractionDigits) throw new RangeError("Money input has unsupported precision.");
  const digits = `${whole}${fraction.padEnd(
    definition.fractionDigits, "0"
  )}`.replace(
    /^0+(?=\d)/, ""
  ) || "0";
  const minor = Number(`${negative ? "-" : ""}${digits}`);

  if (!Number.isSafeInteger(minor)) throw new RangeError("Money value is outside the safe integer range.");

  return minor;
}

export function formatMoney (
  value: number | null | undefined,
  currency: MoneyCurrency,
  display: MoneyDisplayOptions = {}
): string | null {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value)) throw new RangeError("Money value is outside the safe integer range.");
  const definition = resolveCurrency(currency);
  const major = value / 10 ** definition.fractionDigits;
  const formatted = display.locale
    ? new Intl.NumberFormat(display.locale, { useGrouping: display.grouping ?? true, minimumFractionDigits: definition.fractionDigits, maximumFractionDigits: definition.fractionDigits, }).format(major)
    : formatNumber(major, { digits: display.digits, grouping: display.grouping, fractionDigits: definition.fractionDigits, });

  return display.showCurrency ?? true ? `${formatted} ${definition.label}` : formatted;
}
