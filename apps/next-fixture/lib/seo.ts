import { cacheLife, cacheTag } from "next/cache";
import {
  toSeoSite,
  type SeoDocument,
  type SeoRoute,
  type SeoSettingsDoc,
  type SeoSite,
} from "@nexload-sdk/seo";

async function readCms<T>(path: string): Promise<T> {
  const res = await fetch(`${process.env.CMS_URL}/api/seo${path}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`The CMS answered ${res.status} for ${path}`);
  return (await res.json()) as T;
}

export async function getSeoSettings(): Promise<SeoSettingsDoc> {
  "use cache";
  cacheTag("seo-settings");
  cacheLife("hours");
  return readCms("/settings");
}

export async function getSeoRoute(path: string): Promise<SeoRoute> {
  "use cache";
  cacheTag("posts");
  const route = await readCms<SeoRoute>(`/route?path=${encodeURIComponent(path)}`);
  // An unknown address may become a page soon, so keep that answer only for seconds.
  if (route.kind === "page") cacheLife("hours");
  else cacheLife("seconds");
  return route;
}

export async function getSitemapPage(
  source: string,
  page: number,
): Promise<{ docs: SeoDocument[]; hasNextPage: boolean }> {
  "use cache";
  cacheTag(source);
  cacheLife("hours");
  return readCms(`/sitemap/${source}?page=${page}`);
}

// No "use cache" here: a stored site would keep an old SITE_URL.
export async function getSite(): Promise<SeoSite> {
  return toSeoSite(await getSeoSettings(), { url: process.env.SITE_URL! });
}
