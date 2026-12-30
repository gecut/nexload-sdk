import { logger } from "@nexload-sdk/logger";
import type { SeoRoute } from "@nexload-sdk/seo";
import { NextResponse, type NextRequest } from "next/server";

const log = logger.child({ module: "proxy" });

async function lookUpRoute(path: string): Promise<SeoRoute | undefined> {
  const startedAt = performance.now();
  try {
    const res = await fetch(`${process.env.CMS_URL}/api/seo/route?path=${encodeURIComponent(path)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) throw new Error(`The CMS answered ${res.status}`);
    return (await res.json()) as SeoRoute;
  } catch (err) {
    log.warn(
      {
        err,
        event: "cms.lookup.failed",
        path,
        outcome: "failure",
        durationMs: performance.now() - startedAt,
      },
      "Route lookup failed, the page answers instead",
    );
    return undefined;
  }
}

export async function proxy(request: NextRequest) {
  const route = await lookUpRoute(request.nextUrl.pathname);
  // Without an answer of the CMS, let the page try: it may be in the cache.
  if (!route) return NextResponse.next();

  if (route.kind === "missing") {
    // Without `no-store`, Next.js lets a shared cache keep this 404 for a year, also after the page is published.
    return NextResponse.rewrite(new URL("/_not-found", request.url), {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  if (route.kind === "redirect") {
    const response = NextResponse.redirect(new URL(route.location, request.url), 308);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/blog/:slug"],
};
