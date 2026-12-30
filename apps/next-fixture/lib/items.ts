import { cacheLife, cacheTag } from "next/cache";

async function readCms<T>(path: string): Promise<T> {
  const response = await fetch(`${process.env.CMS_URL}${path}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });

  // A cached function that throws stores nothing, so an item that is gone does not replace its old entry.
  if (!response.ok) throw new Error(`The CMS answered ${response.status} for ${path}`);

  return (await response.json()) as T;
}

export async function getItem(slug: string): Promise<{ slug: string; value: number }> {
  "use cache";
  cacheLife("hours");
  cacheTag("items", `item:${slug}`);

  return readCms(`/items/${encodeURIComponent(slug)}`);
}

export async function getItems(): Promise<string[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("items");

  return Object.keys(await readCms<Record<string, number>>("/items"));
}

/** Needs no CMS, so the build can store it. A server with `BUILT_LABEL` shows when the page was made again. */
export async function getBuiltLabel(slug: string): Promise<string> {
  "use cache";
  cacheLife("hours");
  cacheTag(`built:${slug}`);

  return process.env.BUILT_LABEL ?? "build";
}
