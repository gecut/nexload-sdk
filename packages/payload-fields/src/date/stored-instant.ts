import { fromJalali, TEHRAN_TIME_ZONE } from "@nexload-sdk/persian/date";

import type { JalaliPickerAppearance } from "./picker-types.js";

export function toStoredJalaliInstant (
  picked: { year: number, month: number, day: number, hour?: number, minute?: number },
  appearance: JalaliPickerAppearance,
  timeZone = TEHRAN_TIME_ZONE
): string {
  const dateOnly = appearance === "dayOnly" || appearance === "monthOnly";

  return fromJalali({
    year: picked.year,
    month: picked.month,
    day: appearance === "monthOnly" ? 1 : picked.day,
    hour: dateOnly ? 12 : (picked.hour ?? 0),
    minute: dateOnly ? 0 : (picked.minute ?? 0),
  }, { timeZone, }).toISOString();
}
