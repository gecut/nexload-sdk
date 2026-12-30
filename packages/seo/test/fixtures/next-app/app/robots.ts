import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { toSeoSite } from "../../../../dist/index.js";
import { createRobots } from "../../../../dist/next/index.js";
import { getSeoSettings, getSiteUrl } from "../lib/cms";

export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();

  const settings = await getSeoSettings();
  const site = toSeoSite(settings, { url: getSiteUrl() });
  return createRobots({ site });
}
