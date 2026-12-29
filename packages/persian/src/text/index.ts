import { toEnglishDigits, toPersianDigits } from "../digits/index.js";
export { slugify } from "./slugify.js";
export function normalizePersianLetters(input: string | number | null | undefined): string {
  return (typeof input === "string" || typeof input === "number" ? String(input) : "").replace(/[يى]/g, "ی").replace(/(?:\u0643|\u06aa)/g, "ک");
}
export function stripInvisible(input: string | number | null | undefined): string {
  return (typeof input === "string" || typeof input === "number" ? String(input) : "").replace(
    /(?:\u061c|\u200b|\u200d|\u200e|\u200f|[\u202a-\u202e]|[\u2066-\u2069]|\ufeff)/gu,
    "",
  );
}
export function removeDiacritics(input: string | number | null | undefined): string {
  return (typeof input === "string" || typeof input === "number" ? String(input) : "").replace(/[\u064b-\u065f\u0670]/g, "");
}
export function normalizePersianText(
  input: string | number | null | undefined,
  options: { digits?: "keep" | "latin" | "persian" } = {},
): string {
  let result = normalizePersianLetters(stripInvisible((typeof input === "string" || typeof input === "number" ? String(input) : "").normalize("NFKC")))
    .replace(/\s+/g, " ")
    .replace(/\u200c+/g, "‌")
    .trim();

  if (options.digits === "latin") result = toEnglishDigits(result);
  if (options.digits === "persian")
    result = toPersianDigits(toEnglishDigits(result));

  return result;
}
export function toSearchKey(input: string | number | null | undefined): string {
  return removeDiacritics(normalizePersianText(input, { digits: "latin" }))
    .replace(/\u200c/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function toSearchQuery(
  input: string | number | null | undefined,
  options?: { maxTokens?: number; escape?: boolean },
): string {
  const maxTokens = options?.maxTokens ?? 8;

  if (!Number.isInteger(maxTokens) || maxTokens <= 0) {
    throw new TypeError("toSearchQuery: maxTokens must be a positive integer");
  }

  const key = toSearchKey(input);

  if (!key) return "";

  const uniqueTokens = [...new Set(key.split(" "))].slice(0, maxTokens);

  if (options?.escape === false) return uniqueTokens.join(" ");

  return uniqueTokens.map(escapeLikePattern).join(" ");
}

export function toSearchIndexText(
  ...values: Array<string | number | null | undefined>
): string {
  const parts: string[] = [];

  for (const value of values) {
    const normalized = removeDiacritics(
      normalizePersianText(value, { digits: "latin" }),
    );

    if (!normalized) continue;

    for (const token of normalized.split(/\s+/)) {
      const keyed = toSearchKey(token);

      if (!keyed) continue;
      parts.push(keyed);

      if (token.includes("\u200c")) {
        const joined = toSearchKey(token.replace(/\u200c/g, ""));

        if (joined && joined !== keyed) {
          parts.push(joined);
        }
      }
    }
  }

  return parts.join(" ");
}
