import type { Field } from "payload";

/** Timestamps written by the engine, shown read-only in the admin. */
export function readOnlyDate(name: string, { index = false, required = false } = {}): Field {
  return { name, type: "date", index, required, admin: { readOnly: true, date: { pickerAppearance: "dayAndTime" } } };
}

export function jsonField(name: string): Field {
  return { name, type: "json", admin: { readOnly: true } };
}
