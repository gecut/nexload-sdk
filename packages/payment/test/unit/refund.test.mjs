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
