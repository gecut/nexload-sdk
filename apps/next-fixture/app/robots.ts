import type { MetadataRoute } from "next";
import { createRobots } from "@nexload-sdk/seo/next";
import { connection } from "next/server";

import { getSite } from "../lib/seo";

export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  return createRobots({ site: await getSite() });
}
