import type { MetadataRoute } from "next";

import { toSeoSite } from "../../../../dist/index.js";
import { createRobots } from "../../../../dist/next/index.js";
import { getSeoSettings, getSiteUrl } from "../lib/cms";

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const settings = await getSeoSettings();
  const site = toSeoSite(settings, { url: getSiteUrl() });
  return createRobots({ site });
}
