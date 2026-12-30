# Overview & Quick Start

Per-transaction Payload CMS cache revalidation hooks and Next.js route handler.

**Topic:** overview
**Package:** `@nexload-sdk/payload-revalidate` v1.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-revalidate/
**Package:** `@nexload-sdk/payload-revalidate`

**Workspace version:** `1.1.0`

Per-transaction Payload CMS cache revalidation hooks and Next.js route handler.

[npm](https://www.npmjs.com/package/@nexload-sdk/payload-revalidate) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/payload-revalidate)

`@nexload-sdk/payload-revalidate` wires per-transaction Payload CMS collection and global hooks (`hooks()`, `globalHooks()`), `enqueue()` for raw SQL, bulk `skipRevalidate` + `send()` jobs, and a Next.js App Router route handler (`createRevalidateHandler`). It is ESM only; the root entry never imports `next`, and `./next` runs in the Next.js Node.js runtime.

## Installation

```bash
pnpm add @nexload-sdk/payload-revalidate @nexload-sdk/logger payload
```

## Quick Start

Create a single shared `revalidator` on your Payload server, compose its hooks onto collections or globals, and mount `createRevalidateHandler` in Next.js:

```ts
// lib/revalidator.ts (Payload CMS server)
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

```ts
// collections/Products.ts (Payload CMS server)
import type { CollectionConfig } from "payload";
import { revalidator } from "../lib/revalidator";

const productHooks = revalidator.hooks("products", {
  tags: ({ doc }) => ["products", `product:${doc.slug}`],
  paths: ({ doc }) => [`/shop/${doc.slug}`],
});

export const Products: CollectionConfig = {
  slug: "products",
  hooks: {
    afterChange: [...productHooks.afterChange],
    afterDelete: [...productHooks.afterDelete],
  },
  // ...fields
};
```

```ts
// app/api/revalidate/route.ts (Next.js App Router, Node.js runtime)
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

A web server without the secret answers `500` and changes nothing.

A deleted, unpublished, trashed or renamed document expires the tags that hold its `id` or old `slug`, so its old page is gone on the next request. Every other change shows the old page once more while Next.js builds the new one. With localized slugs use the `id`: it covers a rename in every locale. If your app has pages with `generateStaticParams`, read [Prebuilt pages](./guides/#prebuilt-pages) first.

See [guides](./guides/) for hook composition, expiry, visibility rules, delivery, proxy blocking, and testing, and the [API reference](./api/) for exports and wire limits.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)
