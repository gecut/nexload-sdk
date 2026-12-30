import type { SeoSite } from "@nexload-sdk/seo";
import { createSitemap } from "@nexload-sdk/seo/next";
import type { MetadataRoute } from "next";
import { cacheLife, cacheTag } from "next/cache";

import { getSitemapPage } from "@/lib/seo";

/** Stores the whole sitemap. The site is an argument, so another `SITE_URL` makes another entry. */
export async function getProductsSitemap(site: SeoSite): Promise<MetadataRoute.Sitemap> {
  "use cache";
  cacheTag("products", "posts");
  cacheLife("hours");

  return createSitemap({
    site,
    sources: {
      products: (page) => getSitemapPage("products", page),
      posts: (page) => getSitemapPage("posts", page),
    },
  })();
}
