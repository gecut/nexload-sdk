import type { Metadata } from "next";
import { resolveJsonLd, resolveMetadata } from "@nexload-sdk/seo/next";
import { notFound, permanentRedirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { getSeoRoute, getSite } from "../../../lib/seo";

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  await connection();
  const { slug } = await params;
  const route = await getSeoRoute(`/blog/${slug}`);
  return route.kind === "page" ? resolveMetadata(route.page, await getSite()) : {};
}

export default function Page({ params }: PageProps) {
  return (
    <Suspense fallback={null}>
      <Post params={params} />
    </Suspense>
  );
}

async function Post({ params }: PageProps) {
  await connection();
  const { slug } = await params;
  const route = await getSeoRoute(`/blog/${slug}`);
  // proxy.ts answers both cases first. They get here only when its own lookup failed.
  if (route.kind === "redirect") permanentRedirect(route.location);
  if (route.kind === "missing") notFound();

  const jsonLd = resolveJsonLd(route.page, await getSite());

  return (
    <main>
      <h1>{route.page.title}</h1>
      {jsonLd ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      ) : null}
    </main>
  );
}
