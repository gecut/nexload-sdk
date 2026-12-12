import { money, type Money } from "@nexload-sdk/persian";

import { PaymentError } from "./errors.js";
import { divRoundHalfAway } from "./pricing.js";

export type AttemptAmounts = {
  baseAmount: Money;
  adjustmentAmount: Money;
  payableAmount: Money;
};

export type RefundBreakdown = { base: Money; adjustment: Money; total: Money };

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

  if (refundedBase + refundBase > baseAmount) throw new PaymentError("REFUND_EXCEEDS_PAID");

  let total: bigint;
  let adjustment: bigint;

  if (refundedBase + refundBase === baseAmount) {
    total = BigInt(amounts.payableAmount.amount) - BigInt(refundedSoFar.total.amount);
    adjustment = total - refundBase;
  } else {
    adjustment = divRoundHalfAway(BigInt(amounts.adjustmentAmount.amount) * refundBase, baseAmount);
    total = refundBase + adjustment;
  }

  return {
    base: baseRefund,
    adjustment: money(Number(adjustment), unit),
    total: money(Number(total), unit),
  };
}
