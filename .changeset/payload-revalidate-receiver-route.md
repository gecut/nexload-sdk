---
"@nexload-sdk/payload-revalidate": major
---

The documented receiver route and sender file no longer stop `next build` when the build environment has no `WEB_REVALIDATION_SECRET`. `next build` loads each route file, and with it the Payload config. The package code is the same, so change both files.

The route of your web app, because `createRevalidateHandler` throws without a secret:

```ts
// before: app/api/revalidate/route.ts
import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";

export const POST = createRevalidateHandler({
  secret: process.env.WEB_REVALIDATION_SECRET!,
});
```

```ts
// after
import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";

let handler: ReturnType<typeof createRevalidateHandler> | undefined;

// `next build` loads this file, so the secret is read when the first request comes.
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.WEB_REVALIDATION_SECRET;

  if (!secret) throw new Error("WEB_REVALIDATION_SECRET is required");

  handler ??= createRevalidateHandler({ secret });

  return handler(request);
}
```

A server without the secret answers `500` and changes nothing. There is nothing to change in a route that already reads the secret in the request, or that uses `allowUnsigned: true`.

The sender file of your CMS, because it throws without the secret and `createRevalidator` throws without a `url`:

```ts
// before: lib/revalidator.ts
import { createRevalidator } from "@nexload-sdk/payload-revalidate";

const secret = process.env.WEB_REVALIDATION_SECRET;
if (!secret) {
  throw new Error("WEB_REVALIDATION_SECRET is required");
}

export const revalidator = createRevalidator({
  url: process.env.WEB_URL,
  secret,
});
```

```ts
// after
import { createRevalidator, type Revalidator } from "@nexload-sdk/payload-revalidate";

// `next build` of the CMS loads this file too, and needs no secret or URL.
const isBuild = process.env.NEXT_PHASE === "phase-production-build";
const secret = process.env.WEB_REVALIDATION_SECRET;

if (!secret && !isBuild) throw new Error("WEB_REVALIDATION_SECRET is required");

// Next.js gives `instrumentation.ts` a copy of this file of its own. Both copies use one sender, so a `flush()` there waits
// for the changes that the routes saved.
const shared = globalThis as { revalidator?: Revalidator };

export const revalidator = (shared.revalidator ??= createRevalidator({
  enabled: !isBuild,
  url: process.env.WEB_URL,
  secret,
}));
```

A CMS server without the secret still throws. When your CMS build has both values or already skips this check, only the line with `globalThis` is new. It matters when `instrumentation.ts` flushes the revalidator at the shutdown: before, it flushed a copy of its own, got `true` at once, and the changes that still waited were lost. With several revalidators, give each one a name of its own on `globalThis`.
