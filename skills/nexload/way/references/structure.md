# Structure

Lint-enforced: see [rule-index.md](rule-index.md) for ST-01 (allowed `src/` roots; packages may also use `admin/` and `client/` per ST-09), ST-04 (`index.ts` is the public door), ST-05 (`_` files stay in their module), ST-11 and ST-13. File names and roles are in [roles.md](roles.md).

### ST-02 · Write feature code once, in a stack-independent module

Pages, components and domain logic live once in `src/modules/<feature>/`, never in the framework tree. Module names are kebab-case: plural for an entity (`products`, `orders`), a concept name otherwise (`auth`, `checkout`).

```text
bad:  app/(shop)/checkout/_components/price-row.tsx
good: modules/orders/checkout.page.tsx
good: modules/orders/_price-row.comp.tsx
```

### ST-03 · The framework tree only mounts

`app/`, `routes/` and `payload.config.ts` hold thin re-exports or registrations read from a module's `index.ts`. The framework-required default export lives only there.

```ts
// bad: app/(shop)/checkout/page.tsx
export default async function Page() { /* 200 lines of checkout logic */ }
// good: app/(shop)/checkout/page.tsx
export { CheckoutPage as default } from "@/modules/orders";
// good: routes/checkout.tsx
export const Route = createFileRoute("/checkout")({ component: CheckoutPage });
```

### ST-08 · The runtime marker goes after the role in the file name (recommended)

Mark server-only files `.server` and browser-only files `.client`, after the role. Put `"use client"` on the smallest leaf with state, effects, handlers or browser APIs.

```text
bad:  "use client" on modules/products/card.comp.tsx for one onClick
good: modules/products/_add-to-cart.comp.client.tsx
good: modules/products/catalog.service.server.ts
```

### ST-09 · The package root entry is server-safe

A package's `src/index.ts` imports without React, CSS or browser APIs. Client and Admin code goes to `src/admin/` or `src/client/` behind its own subpath export.

```ts
// bad: src/index.ts pulls client React into the server-safe root
export { SlugField } from "./admin/slug-field.comp.js";
// good: src/index.ts
export { slugField } from "./modules/slug/index.js";
// good: src/admin/index.ts, published as the "./admin" subpath
export { SlugField } from "./slug-field.comp.js";
```

### ST-12 · Payload code lives inside the domain module (recommended)

Collections, globals, hooks, access, operations, jobs and endpoints sit in `modules/<domain>/` with role suffixes. `payload.config.ts` only registers them from the module's `index.ts`; no global `collections/` folder. Schema design belongs to `payload-feature-workflow`.

```ts
// bad: endpoint handlers written inline in buildConfig
// good: modules/orders/order.collection.ts, _total.before-change.ts, order.access.ts
// payload.config.ts
export default buildConfig({ collections: [Orders], endpoints: orderEndpoints });
```

### ST-14 · Do not add extra layers or files

Do not split simple code into layers, classes, interfaces or factories. Related types and helpers stay together. A slice folder exists only for a component with several private files.

```ts
// bad: slug-options.interface.ts, slug-formatter.class.ts, slug-formatter.factory.ts for 10 lines
// good: shared/lib/slug.util.ts
export function formatSlug(input: string, options: SlugOptions = {}): string { /* ... */ }
```

## New module checklist

1. Name: kebab-case; plural entity or concept.
2. Files: `[_]<what>.<role>.<ext>`; `<what>` drops the module name.
3. `index.ts` re-exports only what a mount or another module uses.
4. Tests sit beside the file they test; see [testing.md](testing.md).
