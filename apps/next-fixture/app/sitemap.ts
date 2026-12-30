import type { MetadataRoute } from "next";
import { createSitemap } from "@nexload-sdk/seo/next";
import { connection } from "next/server";

import { getSite, getSitemapPage } from "../lib/seo";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();

  const generate = createSitemap({
    site: await getSite(),
    sources: { posts: (page) => getSitemapPage("posts", page) },
  });

  return generate();
}
