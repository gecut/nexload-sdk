import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { toSeoSite } from "../../../../../dist/index.js";
import { resolveSeo } from "../../../../../dist/next/index.js";
import { getSeoRoute, getSeoSettings, getSiteUrl } from "../../lib/cms";

type PageProps = {
  params: Promise<{ path: string[] }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  await connection();

  const { path: segments } = await params;
  const path = `/${segments.join("/")}`;
  const route = await getSeoRoute(path);

  if (route.kind !== "page") {
    return {};
  }

  const settings = await getSeoSettings();
  const site = toSeoSite(settings, { url: getSiteUrl() });
  return resolveSeo(route.page, site).metadata;
}

export default async function CatchAllPage({ params }: PageProps) {
  await connection();

  const { path: segments } = await params;
  const path = `/${segments.join("/")}`;
  const route = await getSeoRoute(path);

  if (route.kind !== "page") {
    notFound();
  }

  const settings = await getSeoSettings();
  const site = toSeoSite(settings, { url: getSiteUrl() });
  const { jsonLd } = resolveSeo(route.page, site);

  return (
    <main>
      <h1>{route.page.title}</h1>
      {jsonLd ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      ) : null}
    </main>
  );
}
