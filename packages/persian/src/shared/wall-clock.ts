type WallParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
};
const DAY = 86400000;
// A time zone can come from a request, and one zone has many accepted spellings.
const FORMATTER_LIMIT = 50;
const formatters = new Map<string, Intl.DateTimeFormat>();
/** Throws a `RangeError` for an unknown zone. Keeps the 50 zones used last. */
export function wallFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);

  if (formatter) {
    formatters.delete(timeZone);
  } else {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", era: "short", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
    });
    if (formatters.size >= FORMATTER_LIMIT) {
      for (const oldest of formatters.keys()) {
        formatters.delete(oldest);
        break;
      }
    }
  }
  formatters.set(timeZone, formatter);

  return formatter;
}
/** What a clock in the zone shows at the instant. */
export function wallTime(instant: number, timeZone: string): WallParts {
  const p = wallFormatter(timeZone).formatToParts(instant);

  if (p.find((v) => v.type === "era")?.value !== "AD") throw new RangeError("Invalid era");
  const n = (type: string) => Number(p.find((v) => v.type === type)?.value);

  return {
    year: n("year"),
    month: n("month"),
    day: n("day"),
    hour: n("hour"),
    minute: n("minute"),
    second: n("second"),
    millisecond: ((instant % 1000) + 1000) % 1000,
  };
}
export function utcTime(p: WallParts): number {
  const d = new Date(0);
  d.setUTCFullYear(p.year, p.month - 1, p.day);
  d.setUTCHours(p.hour, p.minute, p.second, p.millisecond);

  return d.getTime();
}
/**
 * The instant at which a clock in the zone shows `target`, a wall time written
 * as UTC. The earlier of two such instants wins. A wall time that the zone
 * skips takes the smallest offset around it.
 */
export function resolveWall(target: number, timeZone: string): Date {
  // Each lookup formats a date, and most of the instants below are equal.
  const known = new Map<number, number>();
  const offsetAt = (instant: number) => {
    let offset = known.get(instant);

    if (offset === undefined) {
      offset = utcTime(wallTime(instant, timeZone)) - instant;
      known.set(instant, offset);
    }

    return offset;
  };
  const offsets = [...new Set([target, target - DAY, target + DAY, target - offsetAt(target)].map(offsetAt))];
  const candidates = offsets.filter((offset) => offsetAt(target - offset) === offset).map((offset) => target - offset);

  return new Date(candidates.length ? Math.min(...candidates) : target - Math.min(...offsets));
}
