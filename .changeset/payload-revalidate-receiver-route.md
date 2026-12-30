---
"@nexload-sdk/payload-revalidate": major
---

The documented receiver route no longer stops `next build` when the build environment has no `WEB_REVALIDATION_SECRET`. `next build` loads each route file, and `createRevalidateHandler` throws without a secret. The package code is the same, so change the route of your web app:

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
