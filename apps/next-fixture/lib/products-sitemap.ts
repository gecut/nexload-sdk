import type { SeoDocument, SeoSite } from "@nexload-sdk/seo";
import { createSitemap } from "@nexload-sdk/seo/next";
import type { MetadataRoute } from "next";
import { cacheLife, cacheTag } from "next/cache";

/** Reads without a cache of its own, unlike `getSitemapPage`, so only the entry of the whole sitemap can answer while the CMS is down. */
async function readPage(source: string, page: number): Promise<{ docs: SeoDocument[]; hasNextPage: boolean }> {
  const response = await fetch(`${process.env.CMS_URL}/api/seo/sitemap/${source}?page=${page}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) throw new Error(`The CMS answered ${response.status} for ${source}`);

  return (await response.json()) as { docs: SeoDocument[]; hasNextPage: boolean };
}

/** Stores the whole sitemap. The site is an argument, so another `SITE_URL` makes another entry. */
export async function getProductsSitemap(site: SeoSite): Promise<MetadataRoute.Sitemap> {
  "use cache";
  cacheTag("products", "posts", "seo-settings");
  cacheLife("hours");

  return createSitemap({
    site,
    sources: {
      products: (page) => readPage("products", page),
      posts: (page) => readPage("posts", page),
    },
  })();
}
