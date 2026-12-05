---
name: nexload-way
description: "MUST load before writing or refactoring TypeScript or React in a project that follows the nexload way: creating, naming, moving or splitting a file, module, component or helper; extracting repeated code; exports; branching on a union or status. Picks the file role, module location and helper rung. Lint and enola enforce the mechanical rules."
metadata:
  package: "@nexload-sdk/eslint-config"
  audience: consumer
---

# Nexload way

## Invariants

1. File roles come only from the closed [role table](references/roles.md). No role fits: stop and ask.
2. `<what>` never repeats the folder; the export restores context: `modules/products/card.comp.tsx` exports `ProductCard`.
3. No `export default`. Framework mounts re-export: `export { CheckoutPage as default } from "@/modules/orders";`.
4. Branch on a union or status with `ts-pattern` `match().exhaustive()`, never `switch`.
5. Modules are stack-independent; `app/` and `routes/` only re-export a module's `index.ts`.
6. No new layer, file or `shared/` code without a real second consumer today.

## Helper ladder (CD-08)

Extracted code takes the lowest sufficient rung.

| Rung | When | Where | Export |
|---|---|---|---|
| 0 inline | used once; a name adds nothing | in place | none |
| 1 local | repeated, or a name helps; ≤ 15 lines, no independent complexity | same file, above the main unit | none |
| 2 private | > 15 lines **and** independent complexity; or another module file needs it; or file > 250 lines (move largest unit first) | `_<what>.<role>` in the module | named, module-only |
| 3 shared | another module needs it now | `shared/ui/` or `shared/lib/` | from `index.ts` |

- **Independent complexity:** own state, effect or hook; a union branch; own props contract; or behavior needing its own test.
- Local units take all data as props or arguments (no closure over parent state); promotion is then a file move. Local names are short (`Row`); promoted ones carry context (`OrderSummaryRow`).
- **UI composition:** a unit owns its inner layout only; the parent owns spacing between units. Take `children` or a meaningful prop, not boolean mode flags.

```tsx
// before: one <div><dt>…</dt><dd>…</dd></div> pasted three times
type RowProps = { label: string; amount: number };
function Row({ label, amount }: RowProps) {
  return <div className="flex justify-between"><dt>{label}</dt><dd>{formatPrice(amount)}</dd></div>;
}
export function OrderSummary({ order }: OrderSummaryProps) {
  return (
    <dl className="grid gap-2">
      <Row label="Subtotal" amount={order.subtotal} />
      <Row label="Total" amount={order.total} />
    </dl>
  );
}
```

## Red flags

- `utils/`, `helpers.ts`, `common.ts`: write a focused `<what>.util.ts`.
- `_parts/` or `internal/`: put `_<what>.<role>` files beside the owner.
- "Needed later, move it to `shared/`": wait for a second module.
- "The default export was already there": convert it; only mounts keep `export { X as default }`.
- "`switch` is fine here": use `match().exhaustive()`.

## Where to read

| Task | Read |
|---|---|
| New file name, symbol | [roles](references/roles.md); `doctrine.mjs suggest <path> --kind <role>` |
| Module layout, mounts, runtime markers | [structure](references/structure.md) |
| Extract, split, file over 250 lines | [ladder](references/ladder.md) |
| Union, status, transition, result | [patterns](references/patterns.md) |
| Names and exports | [naming](references/naming.md) |
| Input, types, handlers, auth, secrets | [boundaries](references/boundaries.md) |
| Errors, retries, async, state | [errors-async](references/errors-async.md) |
| React render, effects, client boundary | [react](references/react.md) |
| Tests, "done" evidence | [testing](references/testing.md) |
| Scope, root cause, abstractions | [principles](references/principles.md) |
| A rule ID from lint or CLI | [rule index](references/rule-index.md) |
| Logs, packages, design, Payload, Persian | skills `logger`, `nexload-package`, `nexload-design`, `payload-feature-workflow`, `persian` |

## Verify loop

1. `pnpm exec nexload-doctrine verify` (changed files: ESLint, names, `enola check`).
2. No bin: `node node_modules/@nexload-sdk/eslint-config/skills/nexload-way/scripts/doctrine.mjs verify`. Installed by `npx skills add`: `node <skill-dir>/scripts/doctrine.mjs verify`.
3. Fix each `[ID]` at its cause; never suppress it. Repeat until clean.
4. Report commands, exit codes and each check as passed, failed or not run. Show unenforced enola findings to the user, who decides.

Precedence: if another skill's example contradicts this one, this skill wins; report the conflict.
