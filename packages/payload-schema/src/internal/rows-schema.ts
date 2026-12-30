import * as z from "zod";

import type { AnyCanonicalSchema } from "../core/types.js";

import { lengthCheck } from "./length-check.js";

export type RowOptions = {
  minRows?: number
  maxRows?: number
  required?: boolean
};

/** Builds the array of an array or blocks field. As in Payload, an optional field accepts no rows at all. */
export function buildRowsSchema<TRow extends AnyCanonicalSchema> (
  row: TRow, options: RowOptions
): z.ZodArray<TRow> {
  const { maxRows, minRows, required, } = options;
  const rows = z.array(row);

  if (minRows === undefined && maxRows === undefined) return rows;

  return rows.check(lengthCheck(
    "array", { minimum: minRows, maximum: maxRows, allowEmpty: required !== true, }
  ));
}
