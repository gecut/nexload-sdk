import assert from "node:assert/strict";
import test from "node:test";
import { money } from "@nexload-sdk/persian";
import { computePayable } from "../../dist/index.js";

const p = (b, pct, step) => computePayable({ base: money(b, "IRR"), percent: pct, roundingStep: step });

test("percent zero charges base exactly, no rounding", () => {
  assert.equal(p(999_999, 0, money(1000, "IRT")).payable.amount, 999_999);
});
test("positive with IRT step converted to invoice unit", () => {
  const r = p(1_000_000, 5, money(10, "IRT"));
  assert.deepEqual([r.payable.amount, r.adjustment.amount], [1_050_000, 50_000]);
});
test("negative rounds to step, adjustment recomputed", () => {
  const r = p(999_999, -3, money(100, "IRR"));
  assert.deepEqual([r.payable.amount, r.adjustment.amount], [970_000, -29_999]);
});
test("ties away from zero", () => {
  assert.equal(p(1000, 5, money(100, "IRR")).payable.amount, 1100);
});
test("small adjustment may round to zero, never flips sign", () => {
  assert.equal(p(1000, -0.01, money(1000, "IRR")).adjustment.amount, 0);
  assert.equal(p(1000, 0.01, money(1000, "IRR")).adjustment.amount, 0);
});
test("rejects -100, >100, three decimals, non-positive payable", () => {
  assert.throws(() => p(1000, -100, money(1, "IRR")), RangeError);
  assert.throws(() => p(1000, 100.01, money(1, "IRR")), RangeError);
  assert.throws(() => p(1000, 1.234, money(1, "IRR")), RangeError);
  assert.throws(() => p(1000, -99.99, money(1000, "IRR")), RangeError);
});
