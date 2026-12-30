import {
  type DateInput,
  formatJalali,
  TEHRAN_TIME_ZONE,
  toValidDate,
  type ZoneOptions,
} from "../date/index.js";
import { toPersianDigits } from "../digits/index.js";
import { wallFormatter } from "../shared/wall-clock.js";
export function formatRelativeTime(
  date: DateInput | null | undefined,
  options: ZoneOptions & { now?: DateInput; digits?: "persian" | "latin" } = {},
): string | null {
  const value = toValidDate(date, options);

  if (!value) return null;
  try { wallFormatter(options.timeZone ?? TEHRAN_TIME_ZONE); } catch { return null; }
  // The only clock read of the package: a caller that must not read it passes `now`.
  const now = toValidDate(options.now ?? new Date(), options);

  if (!now) return null;
  const delta = value.getTime() - now.getTime(),
    elapsed = Math.abs(delta);

  if (elapsed < 45000) return "همین حالا";
  if (elapsed >= 7 * 86400000) return formatJalali(value, options);
  const [count, unit] =
    elapsed < 3600000
      ? [Math.max(1, Math.floor(elapsed / 60000)), "دقیقه"]
      : elapsed < 86400000
        ? [Math.floor(elapsed / 3600000), "ساعت"]
        : [Math.floor(elapsed / 86400000), "روز"];

  return `${options.digits === "latin" ? count : toPersianDigits(count)} ${unit} ${delta > 0 ? "دیگر" : "پیش"}`;
}
