/** The label of a field as text, or `undefined` when there is none in this language. */
export function fieldLabel (label: unknown, language: string | undefined): string | undefined {
  const text = label && typeof label === "object" && language ? (label as Record<string, unknown>)[language] : label;

  return typeof text === "string" && text ? text : undefined;
}
