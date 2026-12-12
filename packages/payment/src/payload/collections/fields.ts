import type { Field, GroupField } from "payload";

export const ADMIN_GROUP = "Payments";

const MONEY_UNITS = ["IRR", "IRT"] as const;

type MoneyFieldOptions = { required?: boolean; allowNegative?: boolean; label?: string };

/**
 * A `Money` value stored as a group `{ amount, unit }`. `amount` is an integer in `unit`.
 * Optional groups accept both parts or neither.
 */
export function moneyField(name: string, { required = false, allowNegative = false, label }: MoneyFieldOptions = {}): GroupField {
  return {
    name,
    type: "group",
    ...(label === undefined ? {} : { label }),
    fields: [
      {
        name: "amount",
        type: "number",
        required,
        ...(allowNegative ? {} : { min: 0 }),
        validate: (value: unknown, { siblingData }: { siblingData: Record<string, unknown> }) => {
          if (value === null || value === undefined) {
            if (required) return "Amount is required.";

            return isEmpty(siblingData.unit) ? true : "Amount is required when a unit is set.";
          }
          if (typeof value !== "number" || !Number.isSafeInteger(value)) return "Amount must be an integer.";
          if (!allowNegative && value < 0) return "Amount must not be negative.";

          return true;
        },
      },
      {
        name: "unit",
        type: "select",
        required,
        options: [...MONEY_UNITS],
        validate: (value: unknown, { siblingData }: { siblingData: Record<string, unknown> }) => {
          if (!isEmpty(value)) return true;
          if (required) return "Unit is required.";

          return isEmpty(siblingData.amount) ? true : "Unit is required when an amount is set.";
        },
      },
    ],
  };
}

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === "";
}

/** Timestamps written by the engine, shown read-only in the admin. */
export function readOnlyDate(name: string, { index = false, required = false } = {}): Field {
  return { name, type: "date", index, required, admin: { readOnly: true, date: { pickerAppearance: "dayAndTime" } } };
}

export function jsonField(name: string): Field {
  return { name, type: "json", admin: { readOnly: true } };
}
