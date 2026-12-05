# Helper ladder

The rung table, the independent-complexity test and the `Row` example are in [SKILL.md](../SKILL.md). This page covers promotion, the non-UI ladder and the component file contract. Layer and file restraint is ST-14 in [structure.md](structure.md).

### CD-08 · Extracted code takes the lowest sufficient ladder step

Code pulled out of a function or component sits on the first sufficient rung: inline, local, private `_` file, then `shared/`. Move up only when the next rung's condition holds today. Lint (`nexload/local-unit-size`) flags a local unit over 15 lines that calls a hook or `match`, and a file over 250 lines; review judges any other independent complexity.

Rung 2: the local `Row` grew a discount tooltip (`useState`) and a branch on the amount kind. It is now over 15 lines with independent complexity, so it becomes a private file with a context name.

```text
modules/orders/summary.comp.tsx             imports { OrderSummaryRow } from "./_summary-row.comp"
modules/orders/_summary-row.comp.tsx        export function OrderSummaryRow
modules/orders/_summary-row.comp.test.tsx
```

Rung 3 only when another module needs it now: move it to `shared/ui/summary-row.comp.tsx`, export it from the shared `index.ts`, and update every import in the same change. Never import a `_` file from another module.

Non-UI helpers climb the same ladder: a local function above the main function, then `_<what>.util.ts`, then `shared/lib/<what>.util.ts`.

```ts
// bad: modules/orders/_money.util.ts for one 3-line use in one file
// good: local, unexported, above its only caller in modules/orders/pricing.service.ts
function toMinor(amount: number): number {
  return Math.round(amount * 100);
}
export function calcOrderTotal(lines: OrderLine[]): number {
  return lines.reduce((sum, line) => sum + toMinor(line.price) * line.qty, 0);
}
```

File over 250 lines: move the largest local unit out first, then measure again. Do not split by layer, folder or a `utils` bucket.

### RE-07 · Component file contract and placement (recommended)

Each significant component has its own `.comp.tsx` file with a named export and a named props type. Subcomponents and helpers start local in that file and move to a `_` sibling only per CD-08. Never export something only to test it.

```tsx
// bad: ProductCard.tsx
export default function ({ product }: any) { return <article>{product.name}</article>; }
export function formatPrice(n: number) { return n.toLocaleString("fa-IR"); } // exported for a test
```

```tsx
// good: modules/products/card.comp.tsx (siblings: _price.util.ts, _stock-badge.comp.tsx)
export type ProductCardProps = { product: ProductSummary };
export function ProductCard({ product }: ProductCardProps) {
  return <article>{product.name}</article>;
}
```
