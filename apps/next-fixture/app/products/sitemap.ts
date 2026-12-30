import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { getProductsSitemap } from "@/lib/products-sitemap";
import { getSite } from "@/lib/seo";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();

  return getProductsSitemap(await getSite());
}
