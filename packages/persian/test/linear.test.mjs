import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeNumberText, parseNumber } from "../dist/digits/index.js";
import { parseMoney } from "../dist/money/index.js";

function elapsed(run) {
  const start = performance.now();

  run();

  return performance.now() - start;
}

// Both samples hold the same number of characters, so machine load hits both
// alike: linear work gives a ratio near 1, quadratic work a ratio near 16.
function lengthPenalty(parse, unit) {
  const short = unit.repeat(2_000 / unit.length);
  const long = unit.repeat(32_000 / unit.length);
  let many = Infinity;
  let one = Infinity;

  for (let round = 0; round < 5; round++) {
    many = Math.min(many, elapsed(() => {
      for (let i = 0; i < 16; i++) parse(short);
    }));
    one = Math.min(one, elapsed(() => parse(long)));
  }

  return one / many;
}

const parsers = {
  parseNumber,
  normalizeNumberText,
  parseMoney: (text) => parseMoney(text, "IRT"),
};

test("one long text costs no more than the same text in pieces", () => {
  for (const [name, parse] of Object.entries(parsers)) {
    for (const unit of [".", "1", "۱", " ", "1.", "1,", "1 ", "\u200e"]) {
      const penalty = lengthPenalty(parse, unit);

      assert.ok(penalty < 4, `${name} ${JSON.stringify(unit)}: ${penalty.toFixed(1)}`);
    }
    const penalty = lengthPenalty((text) => parse(`1${text}`), ",234");

    assert.ok(penalty < 4, `${name} grouped: ${penalty.toFixed(1)}`);
  }
});
