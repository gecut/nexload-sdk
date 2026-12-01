import type { MetadataRoute } from "next";

import { toSeoSite, type SeoDocument } from "../../../../dist/index.js";
import { createSitemap } from "../../../../dist/next/index.js";
import { getCmsUrl, getSeoSettings, getSiteUrl } from "../lib/cms";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const settings = await getSeoSettings();
  const site = toSeoSite(settings, { url: getSiteUrl() });
  const cmsUrl = getCmsUrl();

  const generate = createSitemap({
    site,
    sources: {
      posts: async (page) => {
        const res = await fetch(`${cmsUrl}/seo/sitemap/posts?page=${page}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error(`Sitemap source failed with status ${res.status}`);
        }
        return (await res.json()) as { docs: SeoDocument[]; hasNextPage: boolean };
      },
    },
  });

  return generate();
}
