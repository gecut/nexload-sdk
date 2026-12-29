import { resolveLanguage } from "../i18n/messages.js";

/** The label of a field as text, or `undefined` when there is none in this language. */
export function fieldLabel (label: unknown, language: string | undefined): string | undefined {
  const texts = label && typeof label === "object" ? label as Record<string, unknown> : undefined;
  // Like the messages: "fa-IR" reads the text of "fa".
  const text = texts ? texts[language ?? ""] ?? texts[resolveLanguage(language)] : label;

  return typeof text === "string" && text ? text : undefined;
}
