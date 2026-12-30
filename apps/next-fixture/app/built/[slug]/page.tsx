import { getBuiltLabel } from "@/lib/items";

export function generateStaticParams() {
  return [{ slug: "x" }];
}

/** Reads `params` at the top. `/built-inside` reads them inside `<Suspense>`, which Next.js refreshes in another way. */
export default async function BuiltPage({ params }: PageProps<"/built/[slug]">) {
  const { slug } = await params;

  return <p id="value">label={await getBuiltLabel(slug)}</p>;
}
