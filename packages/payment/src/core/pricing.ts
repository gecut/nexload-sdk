import { convertMoney, money, type Money } from "@nexload-sdk/persian";

export type ComputePayableInput = {
  base: Money;
  percent: number;
  roundingStep: Money;
};

export type ComputePayableResult = {
  base: Money;
  adjustment: Money;
  payable: Money;
};

/** Integer division rounded to nearest, ties away from zero. `den` must be positive. */
export function divRoundHalfAway(num: bigint, den: bigint): bigint {
  const negative = num < 0n;
  const abs = negative ? -num : num;
  const q = (2n * abs + den) / (2n * den);

  return negative ? -q : q;
}

function toBasisPoints(percent: number): bigint {
  if (!Number.isFinite(percent)) throw new RangeError("percent must be finite");
  if (percent <= -100 || percent > 100) throw new RangeError("percent out of range");
  const scaled = percent * 100;
  const bps = Math.round(scaled);

  if (Math.abs(scaled - bps) > 1e-6) throw new RangeError("percent allows at most two decimals");

  return BigInt(bps);
}

export function computePayable(input: ComputePayableInput): ComputePayableResult {
  const { base, percent, roundingStep } = input;
  const bps = toBasisPoints(percent);

  if (!(roundingStep.amount > 0)) throw new RangeError("roundingStep must be positive");

  // A step in IRR can be less than one IRT. The payable is a whole number of units, so one unit is the smallest step.
  const step = BigInt(Math.max(1, convertMoney(roundingStep, base.unit, { rounding: "round" }).amount));

  let adjustment: bigint;

  if (bps === 0n) {
    adjustment = 0n;
  } else {
    const baseAmount = BigInt(base.amount);
    const raw = baseAmount * (10_000n + bps);
    const payable = divRoundHalfAway(raw, 10_000n * step) * step;

    adjustment = payable - baseAmount;
    if ((bps > 0n && adjustment < 0n) || (bps < 0n && adjustment > 0n)) adjustment = 0n;
  }

  const payableAmount = BigInt(base.amount) + adjustment;

  if (payableAmount <= 0n) throw new RangeError("payable must be positive");

  return {
    base,
    adjustment: money(Number(adjustment), base.unit),
    payable: money(Number(payableAmount), base.unit),
  };
}
