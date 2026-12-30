import assert from "node:assert/strict";
import { test } from "node:test";

import {
  endOfJalaliMonth,
  endOfJalaliYear,
  formatJalali,
  formatJalaliPattern,
  fromJalali,
  parseJalaliDate,
  startOfJalaliMonth,
  startOfJalaliYear,
  toJalali,
} from "../dist/date/index.js";
import { formatNumber } from "../dist/digits/index.js";
import { formatMoney } from "../dist/money/index.js";
import { formatRelativeTime } from "../dist/relative/index.js";

// A prerender with Next.js Cache Components fails on a clock read, so the
// package may read the clock in one documented place only.
function withoutClock(run) {
  const RealDate = globalThis.Date;

  globalThis.Date = class extends RealDate {
    constructor(...args) {
      if (args.length === 0) throw new Error("clock read");
      super(...args);
    }

    static now() {
      throw new Error("clock read");
    }
  };
  try {
    return run();
  } finally {
    globalThis.Date = RealDate;
  }
}

const date = "2025-09-24T10:30:00Z";
const now = "2025-09-24T13:30:00Z";

test("formatting and parsing do not read the clock", () => {
  for (const [name, run] of Object.entries({
    "formatRelativeTime with now": () => assert.equal(formatRelativeTime(date, { now }), "۳ ساعت پیش"),
    "formatRelativeTime of null": () => assert.equal(formatRelativeTime(null), null),
    "formatRelativeTime of bad text": () => assert.equal(formatRelativeTime("bad"), null),
    "formatRelativeTime in an unknown zone": () => assert.equal(formatRelativeTime(date, { timeZone: "Mars/Olympus" }), null),
    formatJalali: () => assert.equal(formatJalali(date), "۲ مهر ۱۴۰۴"),
    formatJalaliPattern: () => assert.equal(formatJalaliPattern(date, "yyyy"), "۱۴۰۴"),
    parseJalaliDate: () => assert.ok(parseJalaliDate("1404/07/02")),
    toJalali: () => assert.equal(toJalali(date).year, 1404),
    fromJalali: () => assert.ok(fromJalali({ year: 1404, month: 7, day: 2 })),
    startOfJalaliMonth: () => assert.ok(startOfJalaliMonth(date)),
    endOfJalaliMonth: () => assert.ok(endOfJalaliMonth(date)),
    startOfJalaliYear: () => assert.ok(startOfJalaliYear(date)),
    endOfJalaliYear: () => assert.ok(endOfJalaliYear(date)),
    formatNumber: () => assert.equal(formatNumber(1), "۱"),
    formatMoney: () => assert.ok(formatMoney({ amount: 1000, unit: "IRT" })),
  }))
    assert.doesNotThrow(() => withoutClock(run), name);
});

test("a relative time without now reads the clock", () => {
  assert.throws(() => withoutClock(() => formatRelativeTime(date)), { message: "clock read" });
});
