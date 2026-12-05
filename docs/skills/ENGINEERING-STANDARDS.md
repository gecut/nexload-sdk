# Nexload Engineering Standards

This document outlines the specialized engineering standards and gatekeeping skills available in `nexload-sdk` under `skills/nexload/`. These skills encode principal-engineer standards directly into the agent's operating model.

---

## 1. Overview of Standards Skills

| Skill | Focus Area | Primary Responsibility |
| --- | --- | --- |
| **`nexload-cto-review`** | Principal Architecture & Approval | Issues a final CTO verdict, score, and priority-ranked (P0/P1/P2) material findings. Strictly review-only (never emits executable fix code). |
| **`nexload-way`** | File Roles, Module Layout & Components | Enforces file roles and names, module layout, helper placement, exports, `match().exhaustive()` branching, and React component behavior. Mechanical rules ship as `@nexload-sdk/eslint-config` lint and the `nexload-doctrine` CLI. |
| **`nexload-package`** | Package & Module Architecture | Enforces clean package boundaries, explicit `package.json` exports, dependency direction, and prevention of cyclical or hidden coupling. |
| **`nexload-design`** | Visual Design Systems & Layout | Enforces design system consistency, layout tokens, responsive design, Solar Icons, and typography rules. |
| **`nexload-design-context`** | Pre-design Context | Compiles source-grounded product, brand, experience and page contracts into validated JSON; no UI design or implementation. |

---

## 2. Key Standards in Detail

### A. `nexload-cto-review` (The Architecture Gatekeeper)
- **Role:** High-judgment technical evaluation and final approval layer for architecture proposals, packages, public APIs, refactors, and production-readiness decisions.
- **Strict Invariant:** This skill is strictly **review-only**. Even on mixed requests ("Review and fix this"), the CTO review skill only evaluates, scores, and describes the required architectural properties that must become true—it never writes patch code, replacement APIs, shell commands, or implementation steps.
- **Review Modes:** Automatically binds one of four review modes: `proposal`, `implementation`, `change`, or `readiness`.
- **Traceable Evidence & Authority:** Every finding must have a concrete evidence anchor (file, line, symbol, manifest, or runtime trace). Distinguishes Instruction Authority from Factual Authority, enforces version-aware technical truth, and evaluates verification freshness (`Fresh`, `Existing`, `Stale`, `Missing`).
- **Scoring & Verdict:**
  - **Verdict:** `Approved`, `Approved with minor issues`, `Needs revision`, `Blocked` (fixable blocker), `Rejected` (fundamentally wrong direction), or `Withheld` (missing decisive evidence).
  - **Score:** Calibrated discrete scores (e.g., 9.5, 9.0, 8.5 ... or `Not assessable`).
  - **Priorities:**
    - `P0`: Blocker (trust/security failure, data corruption, materially false public/runtime contract, or invalid direction).
    - `P1`: Material architecture flaw, unjustified speculative complexity, boundary leak, or business invariant gap.
    - `P2`: Minor non-blocking improvement or public contract polish with local blast radius.


### B. `nexload-way` (Code Structure & Components)
- **Invariants** (summary of [`skills/nexload/way/SKILL.md`](../../skills/nexload/way/SKILL.md)):
  1. File roles come only from the closed role table; if none fits, stop and ask.
  2. `<what>` never repeats the folder; the export adds the context.
  3. No `export default` outside framework mounts and config files.
  4. Branch on a union or status with `ts-pattern` `match().exhaustive()`, never `switch`.
  5. Modules are stack-independent; `app/` and `routes/` only re-export or register from a module's `index.ts`.
  6. No new layer, file or `shared/` code without a real second consumer today.
- **Helper ladder:** extracted code takes the lowest sufficient rung: inline, local (same file, at most 15 lines), private (`_<what>.<role>` in the module), shared (`shared/ui/` or `shared/lib/`, only when another module needs it now).
- **Full rule list:** [`rule-index.md`](../../skills/nexload/way/references/rule-index.md).

### C. `nexload-package` (Monorepo Package Boundaries)
- **Rules:**
  1. Every public package must expose explicit `exports` in `package.json`.
  2. Internal source files in `src/` must never be imported across package boundaries using relative paths (e.g., `../../packages/other/src/...` is strictly prohibited).
  3. Peer dependencies must be explicitly declared and externalized during bundling.
  4. Zero circular dependencies across packages.

### Pre-design context compilation

Use [nexload-design-context](../../skills/nexload/design-context/SKILL.md) before handing a project or scoped flow to a separate design agent. It produces `.design-context/` with sources, claims, observed codebase, brief, brand, experience, layered IA, page contracts, semantic tokens, assets, unknowns and a handoff index. Its bundled JSON Schema validator checks integrity and computes ready/conditional/blocked separately from structural validity. It requires Python 3.10+ and the pinned validator dependency; it does not implement UI or select components. See the skill references for authority, provenance, repeat invocation and validation limits.

### File roles and naming

<!-- gen:nexload-way:start -->
Load the `nexload-way` skill before creating, renaming or moving files. The table below is generated from its manifest.

| role | ext | meaning | folders | example | symbol |
| --- | --- | --- | --- | --- | --- |
| `page` | `tsx` | Renders a full page | `modules/<feature>/` | `checkout.page.tsx` | `CheckoutPage` |
| `layout` | `tsx` | Shared frame for several pages of a module | `modules/<feature>/` | `account.layout.tsx` | `AccountLayout` |
| `skeleton` | `tsx` | Loading state of a page or section | `next to its page` | `checkout.skeleton.tsx` | `CheckoutSkeleton` |
| `comp` | `tsx` | React component (prefix _ when private to the module) | `modules/<feature>/ or shared/ui/` | `modules/products/card.comp.tsx` | `ProductCard` |
| `hook` | `ts` | React hook | `modules/<feature>/` | `modules/carts/state.hook.ts` | `useCartState` |
| `provider` | `tsx` | React context provider | `modules/<feature>/` | `modules/carts/cart.provider.tsx` | `CartProvider` |
| `util` | `ts` | Pure helper function | `next to the module with _, or shared/lib/` | `shared/lib/slug.util.ts` | `formatSlug` |
| `schema` | `ts` | Zod validation schema | `modules/<feature>/` | `modules/orders/checkout.schema.ts` | `checkoutSchema` |
| `adapter` | `ts` | Connects to an external service (gateway, SMS) | `modules/<domain>/` | `modules/payments/zibal.adapter.ts` | `createZibalAdapter` |
| `service` | `ts` | Runs domain logic or a use case | `modules/<domain>/` | `modules/orders/pricing.service.ts` | `calcOrderTotal` |
| `router` | `ts` | Registers RPC or HTTP routes | `modules/<domain>/` | `modules/payments/payment.router.ts` | `paymentRouter` |
| `mapper` | `ts` | Converts data between layers | `modules/<domain>/` | `modules/products/product.mapper.ts` | `toProductDto` |
| `dto` | `ts` | Describes the input or output of an endpoint | `modules/<domain>/` | `modules/customers/create.dto.ts` | `CreateCustomerDto` |
| `contract` | `ts` | API contract between apps | `packages/contracts/src/` | `catalog.contract.ts` | `catalogContract` |
| `entity` | `ts` | Canonical model of an entity | `packages/schema/src/<domain>/` | `payments/payment.entity.ts` | `paymentEntity` |
| `collection` | `ts` | Payload collection | `modules/<domain>/` | `modules/orders/order.collection.ts` | `Orders` |
| `global` | `ts` | Payload global | `modules/<domain>/` | `modules/settings/store.global.ts` | `StoreSettings` |
| `before-validate` | `ts` | Payload collection beforeValidate hook (module-private) | `next to the collection` | `_<what>.before-validate.ts` | `verb-named function` |
| `before-change` | `ts` | Payload collection beforeChange hook (module-private) | `next to the collection` | `_total.before-change.ts` | `computeOrderTotal` |
| `after-change` | `ts` | Payload collection afterChange hook (module-private) | `next to the collection` | `_<what>.after-change.ts` | `verb-named function` |
| `after-read` | `ts` | Payload collection afterRead hook (module-private) | `next to the collection` | `_<what>.after-read.ts` | `verb-named function` |
| `after-delete` | `ts` | Payload collection afterDelete hook (module-private) | `next to the collection` | `_<what>.after-delete.ts` | `verb-named function` |
| `access` | `ts` | Payload access rule | `modules/<domain>/` | `modules/customers/customer.access.ts` | `customerAccess` |
| `operations` | `ts` | Typed operations on the Payload Local API | `modules/<domain>/` | `modules/payments/payment.operations.ts` | `paymentOperations` |
| `job` | `ts` | Background job or task | `modules/<domain>/` | `modules/orders/expiry.job.ts` | `orderExpiryJob` |
| `endpoint` | `ts` | Custom endpoint | `modules/<domain>/` | `modules/catalog/preview.endpoint.ts` | `catalogPreviewEndpoint` |
| `types` | `ts` | Types only | `next to the owner` | `modules/products/card.types.ts` | `ProductCardProps` |
| `constants` | `ts` | Module constants | `modules/<feature>/` | `modules/shop/shop.constants.ts` | `shopPageSize` |
| `errors` | `ts` | Module error classes or codes | `modules/<domain>/` | `modules/payments/payment.errors.ts` | `PaymentDeclinedError` |
<!-- gen:nexload-way:end -->
