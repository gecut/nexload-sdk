---
"@nexload-sdk/seo": major
---

Support `cacheComponents: true` in the documented routes, and read the site URL at request time.

The code of the package did not need `dynamic`, but the examples exported it, and Next.js 16 refuses it with `cacheComponents: true`. Before:

```ts
export const dynamic = "force-dynamic";

export default async function robots() {
  return createRobots({ site: await getSite() });
}
```

After, with and without `cacheComponents`:

```ts
import { connection } from "next/server";

export default async function robots() {
  await connection();
  return createRobots({ site: await getSite() });
}
```

What to do:

- Replace `dynamic` by `await connection()` in `app/sitemap.ts` and `app/robots.ts`. A page calls it in `generateMetadata` and in the component that renders the JSON-LD, inside `<Suspense>`.
- Read `SITE_URL` inside a function, after `connection()`, and not at module level. `next build` then needs neither the site URL nor the CMS, and one image serves the URL of the server that runs it.
- Cache the CMS reads in your own functions with `"use cache"`, `cacheTag` and `cacheLife`. The package holds no cache directive.
- Send the 404 of an unknown address and the 308 of an old one from `proxy.ts`. A streamed page has the status 200 before it knows the answer. Set `Cache-Control: no-store` on both, or a CDN keeps the 404 after the page is published.

The README, the guides and the `seo` skill have the full recipes. They were built and run with Next.js 16.5.3 in both modes.
