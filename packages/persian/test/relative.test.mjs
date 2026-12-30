import assert from "node:assert/strict";
import { test } from "node:test";

import { findProvince, IRAN_PROVINCES } from "../dist/geo/index.js";
import { formatRelativeTime } from "../dist/relative/index.js";

const now = new Date("2025-09-24T10:30:00Z");
test("relative past and future", () => {
  assert.equal(
    formatRelativeTime(new Date(now - 10_000), { now }),
    "همین حالا",
  );
  assert.equal(
    formatRelativeTime(new Date(now - 5 * 60_000), { now }),
    "۵ دقیقه پیش",
  );
  assert.equal(
    formatRelativeTime(new Date(now - 3 * 3_600_000), { now, digits: "latin" }),
    "3 ساعت پیش",
  );
  assert.equal(
    formatRelativeTime(new Date(now - 2 * 86_400_000), { now }),
    "۲ روز پیش",
  );
  assert.equal(
    formatRelativeTime(new Date(+now + 10 * 60_000), { now }),
    "۱۰ دقیقه دیگر",
  );
  assert.equal(
    formatRelativeTime(new Date(now - 30 * 86_400_000), { now }),
    "۳ شهریور ۱۴۰۴",
  );
  assert.equal(formatRelativeTime("bad", { now }), null);
  assert.equal(formatRelativeTime("5", { now }), null);
  assert.equal(formatRelativeTime(now, { now: "abc 7" }), null);
});
test("provinces", () => {
  assert.equal(IRAN_PROVINCES.length, 31);
  assert.equal(new Set(IRAN_PROVINCES.map((p) => p.code)).size, 31);
  assert.equal(findProvince("tehran")?.nameFa, "تهران");
  assert.equal(findProvince(" آذربايجان  شرقي ")?.code, "east-azerbaijan");
  assert.equal(findProvince("Atlantis"), null);
  assert.equal(findProvince("اذربایجان شرقی")?.code, "east-azerbaijan");
  assert.equal(findProvince("constructor"), null);
  for (const province of IRAN_PROVINCES) {
    assert.equal(findProvince(province.nameFa), province);
    assert.equal(findProvince(province.code), province);
  }
});
test("a lookup normalizes only its input", () => {
  const original = String.prototype.normalize;
  const last = IRAN_PROVINCES.at(-1);
  let calls = 0;

  findProvince("tehran");
  String.prototype.normalize = function (...args) {
    calls += 1;

    return original.apply(this, args);
  };
  try {
    assert.equal(findProvince(last.nameFa), last);
    assert.equal(calls, 1);
    calls = 0;
    assert.equal(findProvince("Atlantis"), null);
    assert.equal(calls, 1);
  } finally {
    String.prototype.normalize = original;
  }
});

test("relative minute starts at one", () => { for (const seconds of [45, 59]) { assert.equal(formatRelativeTime(new Date(now - seconds * 1000), { now }), "۱ دقیقه پیش"); assert.equal(formatRelativeTime(new Date(+now + seconds * 1000), { now }), "۱ دقیقه دیگر"); } });
