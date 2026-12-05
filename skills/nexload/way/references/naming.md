# Naming

File names: see [roles.md](roles.md). This page covers symbols.

### NM-01 · Domain names with consistent casing (recommended)

Use domain words that show intent. camelCase for variables, parameters and functions; PascalCase for types, interfaces and React components.

```ts
// bad
const arr2 = data.filter(f);
// good
const overdueInvoices = invoices.filter(isOverdue);
```

### NM-02 · Honest names, no local abbreviations or repeated prefixes (recommended)

Only common abbreviations (`api`, `sms`, `otp`, `seo`, `sku`, `url`). A name never claims more than the value guarantees.

```ts
// bad
const validUser = JSON.parse(raw); // never validated
// good
const parsedUser: unknown = JSON.parse(raw);
```

### NM-03 · Precise verbs for functions, predicates for booleans (recommended)

Functions use precise verbs (`parse`, `resolve`, `load`, `save`); booleans read as predicates (`is`, `has`, `can`, `should`). Add `Async` only when a sync twin exists.

```ts
// bad
async function order(id: string): Promise<Order> {}
// good
async function loadOrder(id: string): Promise<Order> {}
```

### NM-04 · Put the unit and time kind in the name (recommended)

Numbers carry their unit (`Ms`, `Count`, `Amount`). Instants end in `At`; calendar dates end in `Date`. A `const` does not need UPPER_SNAKE_CASE.

```ts
// bad
const TIMEOUT = 5000;
// good
const requestTimeoutMs = 5000;
```

### NM-05 · Exported symbol names make sense without their path

The file name drops the folder, so the exported name carries the context and is unique in the app. Local units on ladder rung 1 are exempt.

```ts
// bad: modules/products/card.comp.tsx
export function Card() {}
// good: modules/products/card.comp.tsx
export function ProductCard() {}
```

### NM-06 · No default exports; the symbol name is the source of truth

Use named exports only. Framework or tool files that require a default (mounts in `app/` and `routes/`, `payload.config.ts`, `*.config.ts`) re-export a module symbol. Do not rename on import with `as`, except to resolve a clash between two external packages. Removing a default from a published package API is a breaking change: convert it anyway and release it as one.

```ts
// bad: modules/products/card.comp.tsx
export default function Card({ product }: Props) {}
// good
export function ProductCard({ product }: ProductCardProps) {}
// good: app/(shop)/products/[slug]/page.tsx
export { ProductPage as default } from "@/modules/products";
```

An existing `export default` in module code is converted with all imports in the same change; "it was already there" is not an exception.

### NM-07 · Stable, semantic machine-readable identifiers

Names that machines filter or branch on (log events, error codes, check and metric names, slugs) are stable and never embed IDs, tenants or timestamps. Events are `domain.entity.action` in past tense; error codes are UPPER_SNAKE_CASE.

```ts
// bad
logger.info({ event: `payment ${paymentId} verify` }, "ok");
// good
logger.info({ event: "payment.attempt.verified", paymentId }, "Payment verified");
```
