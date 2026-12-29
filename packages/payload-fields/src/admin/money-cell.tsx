"use client";

import type { DefaultCellComponentProps } from "payload";

import { DefaultCell } from "@payloadcms/ui";

import { formatMoney, type MoneyCurrencyDefinition, type MoneyDisplayOptions } from "../money/format-money.js";
import { toShownAmount } from "./_shown-amount.js";

type Props = { currency: MoneyCurrencyDefinition; display: MoneyDisplayOptions; displayCurrency?: "IRR" | "IRT" };
export const MoneyCell = ({ currency, display, displayCurrency, ...props }: DefaultCellComponentProps & Props) => {
  const value = props.cellData;
  const amount = typeof value === "number" ? toShownAmount(value, currency, displayCurrency) : null;
  const formatted = amount === null ? "—" : formatMoney(amount, displayCurrency ?? currency, display);

  return <DefaultCell {...props} cellData={formatted} />;
};
