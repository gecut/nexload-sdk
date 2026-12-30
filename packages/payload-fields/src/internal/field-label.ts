import { resolveLanguage } from "../i18n/messages.js";

type LabelI18n = { language?: string, t?: unknown };

/** The label of a field as text, or `undefined` when there is none in this language. */
export function fieldLabel (label: unknown, i18n: LabelI18n | undefined): string | undefined {
  // Payload calls a label function with the same argument.
  const own: unknown = typeof label === "function" ? label({ i18n, t: i18n?.t, }) : label;
  const texts = own && typeof own === "object" ? own as Record<string, unknown> : undefined;
  // Like the messages: "fa-IR" reads the text of "fa".
  const text = texts ? texts[i18n?.language ?? ""] ?? texts[resolveLanguage(i18n?.language)] : own;

  return typeof text === "string" && text ? text : undefined;
}
