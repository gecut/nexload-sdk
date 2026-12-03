# Overview & Quick Start

Per-transaction Payload CMS cache revalidation hooks and Next.js route handler.

**Topic:** overview
**Package:** `@nexload-sdk/payload-revalidate` v1.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-revalidate/
**Package:** `@nexload-sdk/payload-revalidate`

**Workspace version:** `1.0.0`

Per-transaction Payload CMS cache revalidation hooks and Next.js route handler.

[npm](https://www.npmjs.com/package/@nexload-sdk/payload-revalidate) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/payload-revalidate)

`@nexload-sdk/payload-revalidate` wires per-transaction Payload CMS collection and global hooks (`hooks()`, `globalHooks()`), bulk `skipRevalidate` + `send()` jobs, and a Next.js App Router route handler (`createRevalidateHandler`). It ships dual ESM and CJS builds; the root entry never imports `next`, and `./next` runs in the Next.js Node.js runtime.

## Installation

```bash
pnpm add @nexload-sdk/payload-revalidate @nexload-sdk/logger payload
```

## Quick Start

Create a single shared `revalidator` on your Payload server, compose its hooks onto collections or globals, and mount `createRevalidateHandler` in Next.js:

```ts
// lib/revalidator.ts (Payload CMS server)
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

export const POST = createRevalidateHandler({
  secret: process.env.WEB_REVALIDATION_SECRET!,
});
```

See [guides](./guides/) for hook composition, visibility rules, batching, proxy blocking, and testing, and the [API reference](./api/) for exports and wire limits.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)
