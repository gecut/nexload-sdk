import { NextResponse, type NextRequest } from "next/server";

import type { SeoRoute } from "../../../dist/index.js";

export async function proxy(request: NextRequest) {
  const cmsUrl = process.env.CMS_URL;
  if (!cmsUrl) {
    return NextResponse.next();
  }

  const res = await fetch(
    `${cmsUrl}/seo/route?path=${encodeURIComponent(request.nextUrl.pathname)}`,
    { cache: "no-store" },
  );

  if (!res.ok) {
    return NextResponse.next();
  }

  const route = (await res.json()) as SeoRoute;
  if (route.kind === "redirect") {
    const response = NextResponse.redirect(new URL(route.location, request.url), 308);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: "/blog/:path*",
};
