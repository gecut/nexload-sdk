import { stripInvisible } from "../shared/invisible.js";

export function toEnglishDigits(input: string | number | null | undefined): string {
  return (typeof input === "string" || typeof input === "number" ? String(input) : "").replace(/[۰-۹٠-٩]/g, (c) =>
    String(c.charCodeAt(0) - (c >= "۰" ? 1776 : 1632)),
  );
}
export function toPersianDigits(input: string | number | null | undefined): string {
  return (typeof input === "string" || typeof input === "number" ? String(input) : "").replace(/[0-9]/g, (c) =>
    String.fromCharCode(1776 + Number(c)),
  );
}
function isGroupSeparator(char: string): boolean {
  return char === "," || char === "٬" || char === "،" || /\p{Zs}/u.test(char);
}
/**
 * Reads the text of one number and returns it as ASCII `-?\d+(\.\d+)?`, or
 * `null` when the text is not a number. The digits stay as written, so leading
 * zeros, trailing decimal zeros and digits beyond the safe integers are kept.
 *
 * - Persian, Arabic-Indic and ASCII digits. Invisible marks and outer
 *   whitespace are ignored.
 * - An optional sign first: `-`, U+2212 or U+2013. Whitespace after the sign is
 *   ignored.
 * - Group separators are `٬`, `,`, `،` or one space character, such as U+0020,
 *   U+00A0, U+2009 or U+202F. A tab or a line break is none, because it
 *   separates two numbers. Separators may be mixed. The first group has one to
 *   three digits and does not start with a zero; each later group has exactly
 *   three.
 * - One decimal point, `.` or `٫`, with a digit on both sides and no separator
 *   after it.
 */
export function normalizeNumberText(input: string | number | null | undefined): string | null {
  const text = toEnglishDigits(stripInvisible(input)).trim();
  const negative = /^[-\u2212\u2013]/.test(text);
  let result = negative ? "-" : "";
  let run = 0;
  let runStartsWithZero = false;
  let grouped = false;
  let fraction = false;

  for (const char of negative ? text.slice(1).trimStart() : text) {
    if (char >= "0" && char <= "9") {
      if (run === 0) runStartsWithZero = char === "0";
      run++;
      result += char;
    } else if (fraction) {
      return null;
    } else if (char === "." || char === "٫") {
      if (grouped ? run !== 3 : run === 0) return null;
      fraction = true;
      run = 0;
      result += ".";
    } else if (isGroupSeparator(char)) {
      if (grouped ? run !== 3 : run === 0 || run > 3 || runStartsWithZero) return null;
      grouped = true;
      run = 0;
    } else {
      return null;
    }
  }

  return (grouped && !fraction ? run === 3 : run > 0) ? result : null;
}
/** Reads the forms of `normalizeNumberText`. Returns `null` for other text and beyond the safe integers. */
export function parseNumber(input: string | number | null | undefined): number | null {
  const text = normalizeNumberText(input);

  if (text === null) return null;
  const value = Number(text);

  return Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value : null;
}
export type NumberFormatOptions = {
  digits?: "persian" | "latin";
  grouping?: boolean;
  /** Exact number of decimals, 0 to 100. The value is rounded. */
  fractionDigits?: number;
  /**
   * Shortest integer part, an integer from 1 to 21. Zeros fill it from the left,
   * before grouping. `parseNumber` refuses a group after a leading zero, so set
   * `grouping: false` when a number padded beyond three digits is read back.
   */
  minimumIntegerDigits?: number;
};
function decimalString(value: number): string {
  const text = String(value);
  const [coefficient = "", exponent] = text.split("e");

  if (exponent === undefined) return text;
  const negative = coefficient.startsWith("-");
  const digits = coefficient.replace("-", "").replace(".", "");
  const point = 1 + Number(exponent);
  const unsigned = point <= 0
    ? `0.${"0".repeat(-point)}${digits}`
    : point >= digits.length
      ? digits + "0".repeat(point - digits.length)
      : `${digits.slice(0, point)}.${digits.slice(point)}`;

  return negative ? `-${unsigned}` : unsigned;
}
// `Intl` refuses a key outside 0 to 100, so this holds at most 101 formatters.
const fractionFormatters = new Map<number, Intl.NumberFormat>();
function fractionFormatter(fractionDigits: number): Intl.NumberFormat {
  // `Intl` rounds down too, but only after its range check: 100.5 stays refused.
  const digits = fractionDigits > 100 ? fractionDigits : Math.floor(fractionDigits);
  let formatter = fractionFormatters.get(digits);

  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", {
      useGrouping: false,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    fractionFormatters.set(digits, formatter);
  }

  return formatter;
}
/**
 * Writes a number with Persian digits and grouping, or with `digits: "latin"`
 * for text that a machine reads.
 *
 * A negative Persian number starts with U+200E U+2212, so that the sign stays on
 * the left of the digits in right-to-left text; `parseNumber` reads it back.
 * Latin output starts with `-`. A number that is shown as zero has no sign.
 *
 * Throws `RangeError` for text that `parseNumber` refuses, for a number that is
 * not finite or not below 1e21, and for an option outside its range.
 */
export function formatNumber(
  value: string | number | null | undefined,
  options: NumberFormatOptions = {},
): string {
  const parsed = typeof value === "number" ? value : parseNumber(value);

  if (parsed === null || !Number.isFinite(parsed) || Math.abs(parsed) >= 1e21) throw new RangeError("Invalid number");
  const { fractionDigits, minimumIntegerDigits = 1 } = options;

  if (!Number.isInteger(minimumIntegerDigits) || minimumIntegerDigits < 1 || minimumIntegerDigits > 21)
    throw new RangeError("Invalid minimumIntegerDigits");
  const raw = fractionDigits === undefined ? decimalString(parsed) : fractionFormatter(fractionDigits).format(parsed);
  const negative = raw.startsWith("-") && /[1-9]/.test(raw);
  const [digits = "", fraction] = raw.replace("-", "").split(".");
  const integer = digits.padStart(minimumIntegerDigits, "0");
  const persian = options.digits !== "latin";
  const grouped =
    options.grouping === false
      ? integer
      : integer.replace(/\B(?=(\d{3})+(?!\d))/g, persian ? "٬" : ",");
  const result =
    grouped + (fraction === undefined ? "" : (persian ? "٫" : ".") + fraction);

  if (!persian) return negative ? `-${result}` : result;

  return (negative ? "\u200e\u2212" : "") + toPersianDigits(result);
}
