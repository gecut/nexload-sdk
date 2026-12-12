import { money, type Money } from "@nexload-sdk/persian";

import { PaymentError } from "./errors.js";
import { divRoundHalfAway } from "./pricing.js";

export type AttemptAmounts = {
  baseAmount: Money;
  adjustmentAmount: Money;
  payableAmount: Money;
};

export type RefundBreakdown = { base: Money; adjustment: Money; total: Money };

/**
 * Splits a refund of `baseRefund` into its base and pro-rata adjustment parts. The refund that
 * brings the refunded base to the full base amount closes the payment: its total is whatever of
 * `payableAmount` is left. Throws `REFUND_EXCEEDS_PAID` when the base or the total would pass what
 * was paid.
 */
export function refundBreakdown(
  amounts: AttemptAmounts,
  refundedSoFar: { base: Money; total: Money },
  baseRefund: Money,
): RefundBreakdown {
  const unit = amounts.baseAmount.unit;
  const units = [
    amounts.adjustmentAmount,
    amounts.payableAmount,
    refundedSoFar.base,
    refundedSoFar.total,
    baseRefund,
  ];

  if (units.some((m) => m.unit !== unit)) throw new RangeError("refund amounts must share one unit");
  if (baseRefund.amount < 0) throw new RangeError("baseRefund must not be negative");

  const baseAmount = BigInt(amounts.baseAmount.amount);
  const refundBase = BigInt(baseRefund.amount);
  const refundedBase = BigInt(refundedSoFar.base.amount);
  const payable = BigInt(amounts.payableAmount.amount);
  const refundedTotal = BigInt(refundedSoFar.total.amount);

  if (refundedBase + refundBase > baseAmount) throw new PaymentError("REFUND_EXCEEDS_PAID");

  let total: bigint;
  let adjustment: bigint;

  if (refundedBase + refundBase === baseAmount) {
    total = payable - refundedTotal;
    adjustment = total - refundBase;
  } else {
    adjustment = divRoundHalfAway(BigInt(amounts.adjustmentAmount.amount) * refundBase, baseAmount);
    total = refundBase + adjustment;
  }

  // Each partial share is rounded on its own, so the shares can add up past payable; refuse the one
  // that would. The closing refund takes what is left, which this keeps from going negative.
  if (total < 0n || refundedTotal + total > payable) throw new PaymentError("REFUND_EXCEEDS_PAID");

  return {
    base: baseRefund,
    adjustment: money(Number(adjustment), unit),
    total: money(Number(total), unit),
  };
}
