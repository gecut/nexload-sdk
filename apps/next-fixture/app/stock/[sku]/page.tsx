import { Suspense } from "react";

import { getStock } from "@/lib/operations";

type StockProps = Pick<PageProps<"/stock/[sku]">, "params">;

async function Stock({ params }: StockProps) {
  const stock = await getStock((await params).sku);

  if (stock.ok) return <p id="stock">available={stock.data.available}</p>;
  if (stock.error.code === "OUT_OF_STOCK") return <p id="stock">{stock.error.code}={stock.error.data.available}</p>;

  return <p id="stock">{stock.error.code}</p>;
}

export default function StockPage({ params }: StockProps) {
  return <Suspense><Stock params={params} /></Suspense>;
}
