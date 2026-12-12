import assert from "node:assert/strict";
import test from "node:test";
import { money } from "@nexload-sdk/persian";
import { refundBreakdown } from "../../dist/index.js";

const a = {
  baseAmount: money(1_000_000, "IRR"),
  adjustmentAmount: money(50_000, "IRR"),
  payableAmount: money(1_050_000, "IRR"),
};

test("pro-rata refund closes exactly to payable", () => {
  const r1 = refundBreakdown(a, { base: money(0, "IRR"), total: money(0, "IRR") }, money(333_333, "IRR"));
  assert.deepEqual([r1.adjustment.amount, r1.total.amount], [16_667, 350_000]);
  const r3 = refundBreakdown(a, { base: money(666_666, "IRR"), total: money(700_000, "IRR") }, money(333_334, "IRR"));
  assert.deepEqual([r3.adjustment.amount, r3.total.amount], [16_666, 350_000]);
  assert.throws(
    () => refundBreakdown(a, { base: money(1_000_000, "IRR"), total: money(1_050_000, "IRR") }, money(1, "IRR")),
    (e) => e.code === "REFUND_EXCEEDS_PAID",
  );
});

test("pro-rata rounding never lets the refunded total pass payable; the overflowing refund is refused", () => {
  // base 6, adjustment +3, payable 9: each base-1 refund rounds its 0.5 adjustment share up to 1, so totals 2.
  const small = { baseAmount: money(6, "IRR"), adjustmentAmount: money(3, "IRR"), payableAmount: money(9, "IRR") };
  const soFar = { base: money(0, "IRR"), total: money(0, "IRR") };

  for (let i = 0; i < 4; i += 1) {
    const r = refundBreakdown(small, soFar, money(1, "IRR"));

    soFar.base = money(soFar.base.amount + r.base.amount, "IRR");
    soFar.total = money(soFar.total.amount + r.total.amount, "IRR");
    assert.ok(soFar.total.amount <= 9, `running total ${soFar.total.amount} passed payable`);
  }

  assert.deepEqual([soFar.base.amount, soFar.total.amount], [4, 8]);
  // The fifth base-1 refund would total 2 and reach 10 > 9.
  assert.throws(() => refundBreakdown(small, soFar, money(1, "IRR")), (e) => e.code === "REFUND_EXCEEDS_PAID");

  // The closing refund of the last 2 base units closes exactly at payable, never negative.
  const closing = refundBreakdown(small, soFar, money(2, "IRR"));

  assert.equal(closing.total.amount, 1);
  assert.equal(soFar.total.amount + closing.total.amount, 9);
});

test("a closing refund is refused rather than negative when the refunded total already passed payable", () => {
  assert.throws(
    () => refundBreakdown(a, { base: money(500_000, "IRR"), total: money(1_060_000, "IRR") }, money(500_000, "IRR")),
    (e) => e.code === "REFUND_EXCEEDS_PAID",
  );
});
