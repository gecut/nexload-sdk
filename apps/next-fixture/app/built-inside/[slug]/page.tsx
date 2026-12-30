import { Suspense } from "react";

import { getBuiltLabel } from "@/lib/items";

type BuiltProps = Pick<PageProps<"/built-inside/[slug]">, "params">;

export function generateStaticParams() {
  return [{ slug: "x" }];
}

async function Label({ params }: BuiltProps) {
  return <p id="value">label={await getBuiltLabel((await params).slug)}</p>;
}

export default function BuiltInsidePage({ params }: BuiltProps) {
  return <Suspense><Label params={params} /></Suspense>;
}
