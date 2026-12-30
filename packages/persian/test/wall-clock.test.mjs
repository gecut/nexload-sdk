import assert from "node:assert/strict";
import { test } from "node:test";

import { endOfJalaliYear, fromJalali, toJalali, toValidDate } from "../dist/date/index.js";
import { formatRelativeTime } from "../dist/relative/index.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// Runs `run` with a counted Intl.DateTimeFormat. `count.built` holds the zone
// of every new formatter, `count.asked` the number of formatToParts calls.
function counted(run) {
  const Original = Intl.DateTimeFormat;
  const { formatToParts } = Original.prototype;
  const count = { built: [], asked: 0 };

  Intl.DateTimeFormat = new Proxy(Original, {
    construct(target, args) {
      count.built.push(args[1]?.timeZone);

      return new target(...args);
    },
  });
  Original.prototype.formatToParts = function (...args) {
    count.asked++;

    return formatToParts.apply(this, args);
  };
  try {
    run(count);
  } finally {
    Intl.DateTimeFormat = Original;
    Original.prototype.formatToParts = formatToParts;
  }
}

// One zone name in many spellings: the bits of `index` choose the capitals.
function spelling(index) {
  let bit = 0;

  return "asia/tehran".replace(/[a-z]/g, (letter) => (index >> bit++) & 1 ? letter.toUpperCase() : letter);
}

function useSpellings(amount) {
  for (let i = 0; i < amount; i++) assert.equal(toJalali(0, { timeZone: spelling(i) }).year, 1348);
}

test("a relative time builds no formatter after the first", () => {
  const date = "2025-09-24T10:30:00Z";
  const now = "2025-09-24T13:30:00Z";

  counted((count) => {
    formatRelativeTime(date, { now });
    count.built = [];
    for (let i = 0; i < 100; i++) assert.equal(formatRelativeTime(date, { now }), "۳ ساعت پیش");
    assert.equal(count.built.length, 0);
  });
  for (let round = 0; round < 2; round++)
    for (const timeZone of ["Mars/Olympus", ""])
      assert.equal(formatRelativeTime(date, { now, timeZone }), null);
});

test("the zone cache holds 50 formatters", () => {
  for (const [amount, rebuilt] of [[50, 0], [51, 51]]) {
    counted((count) => {
      useSpellings(amount);
      count.built = [];
      useSpellings(amount);
      assert.equal(count.built.length, rebuilt, `${amount} spellings`);
    });
  }
});

test("a zone in use stays cached", () => {
  counted((count) => {
    for (let i = 0; i < 200; i++) {
      toJalali(0, { timeZone: spelling(i) });
      toJalali(0, { timeZone: "UTC" });
    }
    const built = count.built.filter((zone) => zone === "UTC").length;

    assert.ok(built <= 1, `UTC was built ${built} times`);
  });
});

test("an ordinary date asks the zone at most four times", () => {
  for (const [name, limit, run] of [
    ["fromJalali", 4, () => fromJalali({ year: 1404, month: 7, day: 2 })],
    ["toValidDate", 4, () => toValidDate("2025-09-24T10:30:00")],
    ["endOfJalaliYear", 5, () => endOfJalaliYear("2025-09-24T10:30:00Z")],
  ]) {
    counted((count) => {
      run();
      assert.ok(count.asked > 0 && count.asked <= limit, `${name} asked ${count.asked} times`);
    });
  }
});

// The rule in its plain form: four offsets, four candidates, the earliest valid
// candidate wins, and a wall time that does not exist takes the smallest offset.
function referenceResolver(timeZone) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
  });
  const wall = (instant) => {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));

    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  };
  const offset = (instant) => wall(instant) - instant;

  return (target) => {
    const offsets = [offset(target), offset(target - DAY), offset(target + DAY), offset(target - offset(target))];
    const candidates = offsets.map((value) => target - value).filter((instant) => wall(instant) === target);

    return candidates.length ? Math.min(...candidates) : target - Math.min(...offsets);
  };
}

test("clock changes resolve as before", () => {
  for (const [timeZone, start] of [
    ["Asia/Tehran", "1935-06-10"],
    ["Asia/Tehran", "2021-03-20"],
    ["Asia/Tehran", "2021-09-20"],
    ["America/New_York", "2024-03-09"],
    ["America/New_York", "2024-11-02"],
    ["Australia/Lord_Howe", "2024-04-06"],
    ["Pacific/Apia", "2011-12-28"],
  ]) {
    const resolve = referenceResolver(timeZone);
    const first = Date.parse(`${start}T00:00:00Z`);

    for (let target = first; target < first + 4 * DAY; target += HOUR / 4) {
      const text = new Date(target).toISOString().slice(0, -1);

      assert.equal(toValidDate(text, { timeZone })?.getTime(), resolve(target), `${timeZone} ${text}`);
    }
  }
});
