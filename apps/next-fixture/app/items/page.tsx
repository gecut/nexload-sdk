import { connection } from "next/server";
import { Suspense } from "react";

import { getItems } from "@/lib/items";

async function Items() {
  // The build has no CMS.
  await connection();

  return <p id="value">items={(await getItems()).join(",")}</p>;
}

export default function ItemsPage() {
  return <Suspense><Items /></Suspense>;
}
