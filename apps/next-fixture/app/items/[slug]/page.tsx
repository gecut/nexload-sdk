import { logger } from "@nexload-sdk/logger";
import { Suspense } from "react";

import { getItem } from "@/lib/items";

const log = logger.child({ module: "items" });

type ItemProps = Pick<PageProps<"/items/[slug]">, "params">;

async function Item({ params }: ItemProps) {
  const { slug } = await params;

  try {
    const item = await getItem(slug);

    return <p id="value">price={item.value}</p>;
  } catch (err) {
    log.warn({ err, event: "fixture.item.missed", slug }, "Item could not be read");

    return <p id="value">missing</p>;
  }
}

export default function ItemPage({ params }: ItemProps) {
  return <Suspense><Item params={params} /></Suspense>;
}
