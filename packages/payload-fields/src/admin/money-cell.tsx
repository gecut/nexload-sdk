"use client";

import type { DefaultCellComponentProps } from "payload";

import { formatMoney, type MoneyCurrencyDefinition, type MoneyDisplayOptions } from "../money/format-money.js";
import { LinkableCell } from "./_linkable-cell.js";
import { keepMinusInFront, toShownAmount } from "./_shown-amount.js";

type Props = { currency: MoneyCurrencyDefinition; display: MoneyDisplayOptions; displayCurrency?: "IRR" | "IRT" };
export const MoneyCell = ({ currency, display, displayCurrency, ...props }: DefaultCellComponentProps & Props) => {
  const value = props.cellData;
  const amount = typeof value === "number" ? toShownAmount(value, currency, displayCurrency) : null;
  const formatted = amount === null ? null : formatMoney(amount, displayCurrency ?? currency, display);

  return <LinkableCell {...props} cellData={formatted === null ? "—" : keepMinusInFront(formatted)} />;
};
