"use client";

import type { DateFieldClient, DefaultCellComponentProps, TextFieldClient } from "payload";

import { DefaultCell } from "@payloadcms/ui";

import { formatJalaliDate, type JalaliDateDisplayOptions, type JalaliDateValue } from "../date/format-date.js";

export const JalaliDateCell = ({
  display,
  ...props
}: DefaultCellComponentProps<DateFieldClient, JalaliDateValue> & { display?: JalaliDateDisplayOptions }) => (
  <DefaultCell
    {...props}
    cellData={formatJalaliDate(props.cellData, display) ?? "—"}
    // Payload's own date cell parses `cellData` again and throws `RangeError: Invalid time value` on the Jalali text.
    field={{ ...props.field, type: "text" } as TextFieldClient}
  />
);
