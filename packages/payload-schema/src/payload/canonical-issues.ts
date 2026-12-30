import type { FieldHookArgs, PayloadRequest } from "payload";
import type * as z from "zod";

import { ValidationError } from "payload";

const reportedIssues = 3;

/** Joins the first different issues. An issue inside the value has its path in front. */
export function issuesMessage (error: z.ZodError): string {
  const messages = error.issues.map(({ message, path, }) => (path.length
    ? `${path.map(String).join(".")}: ${message}`
    : message));

  return [...new Set(messages)].slice(
    0, reportedIssues
  ).join("; ");
}

function textOrUndefined (value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

/**
 * The label as a text. An object without the panel language gives the fallback language, then its first text.
 * `ValidationError` of Payload would print "undefined" for such an object.
 */
export function resolveLabel (
  label: unknown, req: PayloadRequest
): string | undefined {
  const { i18n, t, } = req;

  if (typeof label === "function") return textOrUndefined((label as (args: unknown) => unknown)({ i18n, t, }));
  if (!label || typeof label !== "object") return textOrUndefined(label);

  const texts = label as Record<string, unknown>;

  return [
    i18n.language,
    i18n.fallbackLanguage
  ].flat().map((language) => (language ? textOrUndefined(texts[language]) : undefined)).find(Boolean)
    ?? Object.values(texts).map(textOrUndefined).find(Boolean);
}

/** The error of one field, for the cases in which Payload does not collect it. */
export function fieldError (
  args: FieldHookArgs, failures: ReadonlyArray<{ locale?: string, message: string }>
): ValidationError {
  const { collection, field, global, path, req, } = args;
  const label = resolveLabel(
    "label" in field ? field.label : undefined, req
  );

  return new ValidationError(
    {
      collection: collection?.slug,
      global: global?.slug,
      errors: failures.map(({ locale, message, }) => ({
        label: label && locale ? `${label} (${locale})` : label,
        message,
        path: path.join("."),
      })),
      req,
    }, req.t
  );
}
