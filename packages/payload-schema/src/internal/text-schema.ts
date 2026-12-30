import * as z from "zod";

import type { TextFieldOptions } from "../core/types.js";

import { lengthCheck } from "./length-check.js";

type TextSchemaOptions = Pick<
  TextFieldOptions<boolean, boolean>,
  "lowercase" | "maxLength" | "minLength" | "pattern" | "trim" | "uppercase"
>;

export function normalizeSlug (value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(
      /[\s_]+/gu, "-"
    )
    .replace(
      /-+/gu, "-"
    )
    .replace(
      /^-|-$/gu, ""
    );
}

/** The shortest accepted length. A slug is never empty. */
export function minimumTextLength (
  options: TextSchemaOptions, slug: boolean
): number | undefined {
  return slug
    ? Math.max(
      1, options.minLength ?? 1
    )
    : options.minLength;
}

/** Builds one `z.string()`: normalization first, then length, then pattern. */
export function buildTextSchema (
  options: TextSchemaOptions, slug: boolean
): z.ZodType<string, string> {
  const checks: Array<z.core.$ZodCheck<string>> = [];
  const minimum = minimumTextLength(
    options, slug
  );

  if (slug) {
    checks.push(z.overwrite(normalizeSlug));
  } else {
    if (options.trim) checks.push(z.trim());
    if (options.lowercase) checks.push(z.toLowerCase());
    if (options.uppercase) checks.push(z.toUpperCase());
  }
  if (minimum !== undefined || options.maxLength !== undefined) {
    checks.push(lengthCheck(
      "string", { minimum, maximum: options.maxLength, }
    ));
  }
  if (options.pattern) checks.push(z.regex(options.pattern));

  return checks.length ? z.string().check(...checks) : z.string();
}
