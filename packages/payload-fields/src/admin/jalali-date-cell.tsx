"use client";

import type { DateFieldClient, DefaultCellComponentProps, TextFieldClient } from "payload";

import { formatJalaliDate, type JalaliDateDisplayOptions, type JalaliDateValue } from "../date/format-date.js";
import { LinkableCell } from "./_linkable-cell.js";

export const JalaliDateCell = ({
  display,
  ...props
}: DefaultCellComponentProps<DateFieldClient, JalaliDateValue> & { display?: JalaliDateDisplayOptions }) => (
  <LinkableCell
    {...props}
    cellData={formatJalaliDate(props.cellData, display) ?? "—"}
    // Payload's own date cell parses `cellData` again and throws `RangeError: Invalid time value` on the Jalali text.
    field={{ ...props.field, type: "text" } as TextFieldClient}
  />
);
